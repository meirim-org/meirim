const { assert } = require('chai');
const sinon = require('sinon');

const iplanApi = require('../../api/lib/iplanApi');
const cronController = require('../../api/controller/cron');

describe('Plan crawler job', function() {
	afterEach(function() {
		sinon.restore();
	});

	it('should fail when no plans were fetched', async function() {
		sinon.stub(iplanApi, 'getBlueLines').resolves([]);

		const error = await cronController.iplan().then(() => null, err => err);

		assert.instanceOf(error, Error);
		assert.equal(error.message, 'no plans were fetched from iplan');
	});
});
