const session = require('express-session');
const KnexSessionStore = require('connect-session-knex')(session);
const config = require('./config');
const { Knex } = require('../service/database');
const Log = require('./log');

// read at startup, so a missing setting stops the server instead of being retried
const secret = config.get('session.secret');
const cookie = config.get('session.cookie');

let middleware;

async function initialize() {
	try {
		// A store whose startup query failed keeps the rejected promise.
		// Create a fresh store on each attempt, before accepting sessions.
		const store = new KnexSessionStore({ knex: Knex });
		await store.ready;
		middleware = session({
			secret,
			resave: false,
			// only store sessions that hold something (a signed-in person),
			// so anonymous visitors and bots don't each add a row for a year
			saveUninitialized: false,
			store,
			cookie
		});
	} catch (err) {
		Log.warn('Session store initialization failed, retrying in 5 seconds: ' + err.message);
		setTimeout(initialize, 5000).unref();
	}
}

initialize();

module.exports = {
	isInitialized: () => Boolean(middleware),
	handle(req, res, next) {
		if (!middleware) return res.sendStatus(503);
		return middleware(req, res, next);
	}
};
