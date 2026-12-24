const assert = require('assert');
const { spawn } = require('child_process');
const { once } = require('events');
const net = require('net');
const path = require('path');
const readline = require('readline');
const axios = require('axios');
const config = require('config');
const { mockDatabase } = require('../mock');
const { Knex } = require('../../api/service/database');
const Person = require('../../api/model/person');

describe('API startup with the database offline', function () {
	const tables = ['person', 'alert'];
	const credentials = { email: 'test@meirim.org', password: '123456' };

	beforeEach(async function () {
		// the API creates the sessions table by itself
		await mockDatabase.dropTables(['sessions', ...tables]);
		await mockDatabase.createTables(tables);
		await Person.forge({ ...credentials, name: 'test', type: '0', status: 1 }).save();
	});

	afterEach(async function () {
		await mockDatabase.dropTables(['sessions', ...tables]);
	});

	it('recovers readiness and completes /api/me in the same process', async function () {
		this.timeout(30000);
		const database = config.get('test.database.connection');
		let online = false;
		const proxy = net.createServer(client => {
			if (!online) {
				client.destroy();
				return;
			}
			const upstream = net.connect(database.port, database.host);
			client.on('error', () => upstream.destroy());
			upstream.on('error', () => client.destroy());
			client.on('close', () => upstream.destroy());
			upstream.on('close', () => client.destroy());
			client.pipe(upstream).pipe(client);
		});
		proxy.listen(0, '127.0.0.1');
		await once(proxy, 'listening');
		const refusedConnection = once(proxy, 'connection');

		const api = spawn(process.execPath, ['bin/serve'], {
			cwd: path.resolve(__dirname, '../..'),
			env: {
				...process.env,
				NODE_ENV: 'test',
				PORT: '0',
				NODE_CONFIG: JSON.stringify({
					sentry_dsn: '',
					session: { secret: 'test' },
					test: { database: { connection: { ...database, host: '127.0.0.1', port: proxy.address().port } } }
				})
			},
			stdio: ['ignore', 'pipe', 'inherit']
		});

		try {
			let port;
			for await (const line of readline.createInterface({ input: api.stdout })) {
				const match = line.match(/Listening on port (\d+)/);
				if (match) {
					port = match[1];
					break;
				}
			}
			assert.ok(port, 'API should listen while the database is offline');
			const http = axios.create({
				baseURL: 'http://127.0.0.1:' + port,
				timeout: 2000,
				headers: { 'X-Forwarded-Proto': 'https' },
				validateStatus: () => true
			});
			await refusedConnection;
			assert.strictEqual((await http.get('/health')).status, 503);
			assert.strictEqual((await http.get('/api/me')).status, 503);

			online = true;
			let status;
			const deadline = Date.now() + 15000;
			do {
				status = (await http.get('/health')).status;
				if (status === 200) break;
				await new Promise(resolve => setTimeout(resolve, 100));
			} while (Date.now() < deadline);
			assert.strictEqual(status, 200, 'readiness should recover without restarting the API');
			const response = await http.get('/api/me');
			assert.strictEqual(response.status, 403);
			assert.strictEqual(response.data.data, 'Must be logged in');
			assert.strictEqual(response.headers['set-cookie'], undefined, 'anonymous visitors should not get a cookie');
			assert.strictEqual((await Knex('sessions')).length, 0, 'anonymous visitors should not be stored');

			const signedIn = await http.post('/api/sign/in', credentials);
			assert.strictEqual(signedIn.status, 200);
			assert.strictEqual((await Knex('sessions')).length, 1, 'signed-in people should be stored');
			const cookie = signedIn.headers['set-cookie'][0].split(';')[0];
			const returning = await http.get('/api/me', { headers: { Cookie: cookie } });
			assert.strictEqual(returning.status, 200, 'the saved session should be reused');
			assert.strictEqual(returning.data.me.name, 'test');
		} finally {
			if (api.exitCode === null && api.signalCode === null) {
				const exited = once(api, 'exit');
				api.kill();
				await exited;
			}
			await new Promise(resolve => proxy.close(resolve));
		}
	});
});
