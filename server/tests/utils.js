const fs = require('fs');
const path = require('path');
const os = require('os');

const { unescape } = require('lodash');
const sinon = require('sinon');

const delay = duration => new Promise(resolve => setTimeout(resolve, duration));

exports.wait = async timeInSeconds => {
	const time = parseInt(timeInSeconds) * 1000;
	await delay(time);
};

exports.fakeEmailVerification = sinon.fake(function(email, options, cb) {
	if (email && email.toLowerCase().endsWith('@meirim.org')) {
		cb(null, {success: true, code: 1, banner: 'string'});
	} else {
		const domain = email.split(/[@]/).splice(-1)[0].toLowerCase();
		cb(new Error(`queryMx ENOTFOUND ${domain}`), {success: false, code: 5});
	}
});

exports.createTempFile = fileName => {
	return new Promise((resolve) => {
		const fileStream = fs.createWriteStream(path.join(os.tmpdir(), fileName));

		// wait for stream to emit the open event as the file is not yet created until then
		fileStream.on('open', () => {
			resolve(fileStream);
		});
	});
};

// mock what happens when a plan is fetched from mavat: the plan page is opened,
// and the page then requests the plan's data from mavat's api
exports.mockMavatPlan = (nockScope, mavatId, responseFile) => {
	// response files were saved from a browser, which wraps the json with html
	const [, escapedJson] = fs.readFileSync(responseFile, 'utf8').match(/<pre[^>]*>([\s\S]*)<\/pre>/);
	const apiPath = `/rest/api/SV4/1?mid=${mavatId}`;

	return nockScope
		.get(`/SV4/1/${mavatId}/310`)
		.reply(200, `<html><body><script>fetch('${apiPath}')</script></body></html>`, { 'Content-Type': 'text/html' })
		.get(apiPath)
		.reply(200, unescape(escapedJson), { 'Content-Type': 'application/json' });
};
