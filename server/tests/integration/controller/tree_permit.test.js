const { expect } = require('chai');
const { mockDatabase } = require('../../mock');
const { Knex } = require('../../../api/service/database');
const TreePermitController = require('../../../api/controller/tree_permit');

describe('Tree permit controller', function() {
	const tables = ['tree_permit'];

	beforeEach(async function() {
		await mockDatabase.createTables(tables);
	});

	afterEach(async function() {
		await mockDatabase.dropTables(tables);
	});

	it('should list permits open for objection first, starting with the closest deadline', async function() {
		const daysToDeadline = [5, -1, 0, -10, 1];
		await Knex('tree_permit').insert(daysToDeadline.map(days => ({
			permit_number: String(days),
			place: 'חיפה',
			// deadlines are saved with an evening hour
			last_date_to_objection: Knex.raw('DATE_ADD(current_date(), INTERVAL ? HOUR)', [days * 24 + 20])
		})));

		const permits = await TreePermitController.browse({ query: {} });

		// a permit is still open on the day of its deadline.
		// closed permits come last, and the ones that closed recently are above the old ones
		expect(permits.map(permit => permit.get('permit_number'))).to.eql(['0', '1', '5', '-1', '-10']);
	});
});
