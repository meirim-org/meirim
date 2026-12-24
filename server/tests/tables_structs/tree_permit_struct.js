const tpc = require('../../api/model/tree_permit_constants');

const TreePermitStruct = function(table) {
	table.increments();
	[
		tpc.REGIONAL_OFFICE, tpc.PERMIT_NUMBER, tpc.ACTION, tpc.PERSON_REQUEST_NAME,
		tpc.APPROVER_NAME, tpc.APPROVER_TITLE, tpc.REASON_SHORT, tpc.REASON_DETAILED,
		tpc.COMMENTS_IN_DOC, tpc.PLACE, tpc.STREET, tpc.STREET_NUMBER, tpc.GUSH, tpc.HELKA
	].forEach(column => table.string(column));
	[
		tpc.PERMIT_ISSUE_DATE, tpc.START_DATE, tpc.END_DATE, tpc.LAST_DATE_TO_OBJECTION
	].forEach(column => table.datetime(column));
	table.integer(tpc.SENT);
	table.specificType(tpc.GEOM, 'GEOMETRY');
	table.text(tpc.TREES_PER_PERMIT);
	table.integer(tpc.TOTAL_TREES);
	table.text(tpc.TREE_PERMIT_URL);
	table.timestamps(true, true);
	return table;
};

module.exports = TreePermitStruct;
