// Reads the OpenStreetMap extract of Agnone's old town (data/agnone-oldtown-osm.json, ODbL,
// "© OpenStreetMap contributors") and turns it into a local plan in meters.
//
// The street net is today's, not an 1800s survey, and the names are today's: many date from the
// unification years and the names before 1860 are not known. The map card says both.

// Local frame: origin at Piazza Plebiscito, x east, z south (north is -z), meters.
const LAT0 = 41.8100, LON0 = 14.3780;
const KX = 111320 * Math.cos( LAT0 * Math.PI / 180 ), KZ = 110540;
const ORIGIN = { x: - 986, z: 445 };

// The part of the town the walk covers (local meters), with room for what is seen past the ends.
export const AOI = { x0: - 280, x1: 560, z0: - 270, z1: 330 };

const WIDTH = { tertiary: 7.0, unclassified: 6.0, residential: 5.2, service: 4.0, pedestrian: 6.0, footway: 2.6, steps: 2.6, path: 2.0, track: 3.0, living_street: 4.5 };

export function project( lat, lon ) {

	return { x: ( lon - LON0 ) * KX - ORIGIN.x, z: - ( lat - LAT0 ) * KZ - ORIGIN.z };

}

export function unproject( x, z ) {

	return { lat: LAT0 - ( z + ORIGIN.z ) / KZ, lon: LON0 + ( x + ORIGIN.x ) / KX };

}

function inAOI( p, m = 0 ) {

	return p.x > AOI.x0 - m && p.x < AOI.x1 + m && p.z > AOI.z0 - m && p.z < AOI.z1 + m;

}

function area( pts ) {

	let a = 0;
	for ( let i = 0; i < pts.length; i ++ ) {

		const p = pts[ i ], q = pts[ ( i + 1 ) % pts.length ];
		a += p.x * q.z - q.x * p.z;

	}

	return a / 2;

}

export async function loadPlan( url ) {

	const res = await fetch( url );
	if ( ! res.ok ) throw new Error( `map data: ${res.status}` );
	const data = await res.json();
	const nodes = new Map();
	for ( const e of data.elements ) if ( e.type === 'node' ) nodes.set( e.id, e );

	const buildings = [], streets = [], squares = [], points = [];
	for ( const e of data.elements ) {

		const tags = e.tags || {};
		if ( e.type === 'node' ) {

			if ( tags.name && ( tags.amenity === 'place_of_worship' || tags.historic ) ) points.push( { name: tags.name, tags, ...project( e.lat, e.lon ) } );
			continue;

		}

		if ( e.type !== 'way' ) continue;
		const pts = e.nodes.map( ( id ) => nodes.get( id ) ).filter( Boolean ).map( ( n ) => project( n.lat, n.lon ) );
		if ( pts.length < 2 ) continue;
		const closed = e.nodes[ 0 ] === e.nodes[ e.nodes.length - 1 ];
		if ( tags.building && closed ) {

			pts.pop();
			if ( ! pts.some( ( p ) => inAOI( p, 30 ) ) ) continue;
			let a = area( pts );
			if ( Math.abs( a ) < 6 ) continue;
			if ( a < 0 ) {

				pts.reverse(); // one winding for all, so (dz, -dx) is each edge's outward normal
				a = - a;

			}
			buildings.push( { id: e.id, name: tags.name || '', tags, pts, area: a } );

		} else if ( tags.highway ) {

			if ( ! pts.some( ( p ) => inAOI( p, 60 ) ) ) continue;
			const hw = ( WIDTH[ tags.highway ] ?? 4.0 ) / 2;
			streets.push( { id: e.id, name: tags.name || '', oldName: tags.old_name || '', type: tags.highway, hw, pts } );

		} else if ( ( tags.place === 'square' || tags[ 'area:highway' ] ) && closed ) {

			pts.pop();
			squares.push( { name: tags.name || '', pts } );

		}

	}

	return { buildings, streets, squares, points };

}
