const { assert } = require('chai');
const sinon = require('sinon');
const axios = require('axios');
const Bluebird = require('bluebird');

const Log = require('../../api/lib/log');
const iplanApi = require('../../api/lib/iplanApi');

const createPage = (ids, exceededTransferLimit) => ({
	data: {
		geometryType: 'esriGeometryPolygon',
		fields: ['objectid', 'pl_number', 'mp_id'].map(name => ({ name })),
		exceededTransferLimit,
		features: ids.map(id => ({
			attributes: { objectid: id, pl_number: `plan-${id}`, mp_id: id },
			geometry: { rings: [[[0, 0], [0, 10], [10, 10], [0, 0]]] }
		}))
	}
});

// iplan reports errors in the body of a successful response
const errorPage = { data: { error: { code: 500, message: 'Error performing query operation' } } };

describe('Fetching iplan blue lines', function() {
	let sinonSandbox;
	let get;
	let delay;

	beforeEach(function() {
		sinonSandbox = sinon.createSandbox();
		get = sinonSandbox.stub(axios, 'get');
		delay = sinonSandbox.stub(Bluebird, 'delay').resolves();
		sinonSandbox.stub(Log, 'error');
	});

	afterEach(function() {
		sinonSandbox.restore();
	});

	it('should retry a failed page and keep the plans of all pages', async function() {
		get.onCall(0).resolves(createPage([1, 2], true));
		get.onCall(1).resolves(errorPage);
		get.onCall(2).rejects(new Error('socket hang up'));
		get.onCall(3).resolves(createPage([3], false));

		const plans = await iplanApi.getBlueLines();

		assert.deepEqual(plans.map(plan => plan.properties.PL_NUMBER), ['plan-1', 'plan-2', 'plan-3']);
		assert.deepEqual(delay.args, [[5000], [15000]]);
		// the retries asked for the same page
		assert.equal(get.args[2][0], get.args[1][0]);
		assert.equal(get.args[3][0], get.args[1][0]);
		assert.equal(Log.error.callCount, 0);
	});

	it('should give up when a page keeps failing', async function() {
		get.resolves(errorPage);
		get.onCall(0).resolves(createPage([1, 2], true));

		const plans = await iplanApi.getBlueLines();

		assert.deepEqual(plans, []);
		// the first page, then the second page and its three retries
		assert.equal(get.callCount, 5);
		assert.equal(Log.error.callCount, 1);
	});
});
