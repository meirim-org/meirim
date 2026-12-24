const { assert } = require('chai');
const sinon = require('sinon');

const Log = require('../../api/lib/log');
const { runAndReport } = require('../../metrics');

describe('Running a job', function() {
	let sinonSandbox;

	beforeEach(function() {
		sinonSandbox = sinon.createSandbox();
		sinonSandbox.useFakeTimers({ toFake: ['setTimeout'] });
		sinonSandbox.stub(process, 'exit');
		sinonSandbox.stub(Log, 'error');
	});

	afterEach(function() {
		sinonSandbox.restore();
	});

	it('should log why a job failed before waiting to exit', async function() {
		const error = new Error('something broke');

		const job = runAndReport({ name: 'demo_job', func: () => Promise.reject(error) });
		await new Promise(resolve => setImmediate(resolve));

		assert.deepEqual(Log.error.args, [['failed to run - demo_job', error]]);
		assert.equal(process.exit.callCount, 0);

		sinonSandbox.clock.tick(3000);
		await job;

		assert.deepEqual(process.exit.args, [[1]]);
	});
});
