const axios = require('axios');
const GeoJSON = require('esri-to-geojson');
const Bluebird = require('bluebird');
const _ = require('lodash');
// const proj4 = require('proj4');
const reproject = require('reproject');
const Config = require('../lib/config');
const Log = require('../lib/log');

const BASE_AGS_URL =
    'https://ags.iplan.gov.il/arcgisiplan/rest/services/PlanningPublic/Xplan/MapServer';
// "https://ags.iplan.gov.il/arcgis/rest/services/" +
// "PlanningPublic/Xplan_2039/MapServer";

//const MAVAT_SERVICE_ID = 1;

const options = {
	rejectUnauthorized: false,
	headers: {
		'User-Agent': Config.get('general.userAgent')
	},
	json: true
};

// const fields = [
// 	'objectid',
// 	'shape',
// 	//	'plan_area_code',
// 	//	'jurstiction_code',
// 	'plan_county_name',
// 	//	'plan_county_code',
// 	'entity_subtype_desc',
// 	'pl_number',
// 	'pl_name',
// 	'pl_area_dunam',
// 	'depositing_date',
// 	'mp_id',
// 	// 'DATE_SAF',
// 	// 'PL_LAST_DEPOSIT_DATE',
// 	// 'PL_REJECTION_DATE',
// 	// 'PLAN_CHARACTOR_NAME',
// 	// 'מטרות',
// 	// 'PQ_AUTHORISED_QUANTITY_110',
// 	// 'PQ_AUTHORISED_QUANTITY_120',
// 	'pl_date_8',
// 	'pl_landuse_string',
// 	//	'station',
// 	'station_desc',
// 	'pl_by_auth_of',
// 	'pl_url',
// 	'shape_area',
// 	'quantity_delta_120',
// 	'quantity_delta_125',
// 	'last_update',
// 	'pl_order_print_version',
// 	'pl_tasrit_prn_version'
// ];

// const EPSG2039 = proj4.Proj(
// 	'+proj=tmerc +lat_0=31.73439361111111 +lon_0=35.20451694444445 +k=1.0000067 +x_0=219529.584 +y_0=626907.39 +ellps=GRS80 +towgs84=-48,55,52,0,0,0,0 +units=m +no_defs'
// );

const EPSG3857 =
	'+proj=merc +a=6378137 +b=6378137 +lat_ts=0.0 +lon_0=0.0 +x_0=0.0 +y_0=0 +k=1.0 +units=m +nadgrids=@null +wktext  +no_defs';

const BLUE_LINES_FIELDS = [
	'objectid',
	'shape',
	'plan_county_name',
	'entity_subtype_desc',
	'pl_number',
	'pl_name',
	'pl_url',
	'mp_id'
];

// max number of pages to fetch, as a safety net against endless loops
const MAX_BLUE_LINES_PAGES = 1000;

// how long to wait before each retry of a failed page, in milliseconds.
// iplan has temporary errors, and one missing page fails the whole crawl
const BLUE_LINES_RETRY_DELAYS = [5000, 15000, 30000];

// TODO: save the links of the new website and the old website
const buildMavatURL = (
	serviceId = 1,
	fieldsToFill = BLUE_LINES_FIELDS,
	whereClause = 'objectid>0',
	returnGeometry = 'true',
	resultOffset
) => {
	const params = new URLSearchParams({
		f: 'json',
		outFields: fieldsToFill.join(','),
		returnGeometry: String(returnGeometry),
		where: whereClause,
		outSR: '3857'
	});
	if (resultOffset !== undefined) {
		// ArcGIS returns at most maxRecordCount features per request,
		// so results must be paged with a stable order
		params.set('orderByFields', 'objectid');
		params.set('resultOffset', String(resultOffset));
	}
	return `${BASE_AGS_URL}/${serviceId}/query?${params.toString()}`;
};

// gov.il servers answer blocked or unknown requests with an HTML error page
// and a 200 status, so make sure we actually got ArcGIS JSON back
const getArcgisJson = async (url) => {
	const response = await axios.get(url, options);
	const { data } = response;
	if (!data || typeof data !== 'object') {
		throw new Error(`iplan returned a non-JSON response (${String(data).slice(0, 100)})`);
	}
	if (data.error) {
		throw new Error(`iplan returned an error: ${JSON.stringify(data.error)}`);
	}
	return data;
};

// case-insensitive attribute read, since iplan field names are lowercase
const getAttribute = (attributes, name) => {
	if (!attributes) return undefined;
	const key = Object.keys(attributes).find(k => k.toLowerCase() === name.toLowerCase());
	return key === undefined ? undefined : attributes[key];
};


const getPlanMPID = (planUrl) => {
	var regex = 'https://mavat.iplan.gov.il/SV4/1/(.+)/310';
	const res = new RegExp(regex).exec(planUrl);
	if (res && res.length > 0) return res[1];
};

const getBlueLinesPage = async (url) => {
	for (const delay of BLUE_LINES_RETRY_DELAYS) {
		try {
			return await getArcgisJson(url);
		} catch (error) {
			Log.warn(`blue lines page failed, retrying in ${delay / 1000} seconds: ${error.message}`);
			await Bluebird.delay(delay);
		}
	}
	return getArcgisJson(url);
};

const getBlueLines = async () => {
	// we need MP_ID field to know the id in the new mavat website.
	// xplan doesn't have MP_ID in the polygons API (service id of 0)
	// so we query the centroid API (service id of 1) as well in order to get MP_ID.
	try {
		const esriFeatures = [];
		let firstPage;
		let firstObjectIdOfPreviousPage;

		for (let page = 0; page < MAX_BLUE_LINES_PAGES; page++) {
			const url = buildMavatURL(1, BLUE_LINES_FIELDS, 'objectid>0', 'true', esriFeatures.length);
			Log.info(`blue lines page ${page}: ${url}`);
			const data = await getBlueLinesPage(url);
			const features = data.features || [];

			if (page === 0) {
				firstPage = data;
			}

			// a server without pagination support ignores resultOffset and
			// returns the first page again. stop instead of looping forever
			const firstObjectId = features.length ? getAttribute(features[0].attributes, 'objectid') : undefined;
			if (page > 0 && firstObjectId !== undefined && firstObjectId === firstObjectIdOfPreviousPage) {
				Log.error('iplan ignored resultOffset, blue lines list is incomplete', { fetched: esriFeatures.length });
				break;
			}
			firstObjectIdOfPreviousPage = firstObjectId;

			esriFeatures.push(...features);

			if (!data.exceededTransferLimit || features.length === 0) {
				break;
			}
		}

		// same shape as a single response (fields, geometryType...), with all pages' features
		const geojson = GeoJSON.fromEsri(Object.assign({}, firstPage, { features: esriFeatures }), {});
		Log.info('mavat plans', { plans: geojson.features.length });

		// Need to populate all plans with their MP_ID
		// TODO- export to a mapping function
		for (const datum of geojson.features) {
			for (let prop in datum.properties) {
				datum.properties[prop.toUpperCase()] = datum.properties[prop];
				delete datum.properties[prop];
			}
			const agamId = datum.properties.MP_ID || getPlanMPID(datum.properties.PL_URL);
			if (agamId) {
				datum.properties.MP_ID = agamId;
				datum.properties.plan_new_mavat_url = datum.properties.PL_URL;
			}
		}
		return Bluebird.map(
			geojson.features,
			(datum) => Object.assign({}, datum, {
				geometry: reproject.toWgs84(datum.geometry, EPSG3857) })
		);

	} catch (error) {
		Log.error('Failed getting blue lines plans', error);
		return [];
	}

};

const getPlanningCouncils = () => {
	const url = `${BASE_AGS_URL}/2/query?f=json&outFields=CodeMT,MT_Heb&returnGeometry=false&where=OBJECTID%3E0`;
	Log.debug('Fetch', url);
	const requestOptions = _.clone(options);
	requestOptions.uri = url;
	return Request(requestOptions);
};

module.exports = {
	getBlueLines,
	getPlanningCouncils,
	buildMavatURL,
	getArcgisJson,
	getAttribute
};
