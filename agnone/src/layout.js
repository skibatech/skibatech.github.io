// LAYOUT GUESSED. Everything in this file is a neutral, generic hill-town piazza and lane, made up
// for the first slice. It is not Agnone's documented plan. Where the research notes document the
// layout, that replaces this, and anything still guessed keeps a "guessed" note here.

import * as THREE from 'three';
import { clamp, lerp } from './util.js';

export const LAYOUT_GUESSED = true;

// Piazza: flat, y = 0. North is -z. The church closes the north side (guessed).
export const PIAZZA = { x0: - 20, x1: 20, z0: - 14, z1: 14 };
export const FOUNTAIN = { x: 0, z: 2, r: 3.2 }; // guessed
export const CHURCH = { x0: - 8, x1: 8, z: - 14 }; // guessed
export const TOWER = { x0: 8.6, x1: 14.1, z0: - 19.6, z1: - 14.1 }; // guessed

// The lane leaves the piazza's south-west corner and falls toward a lookout (guessed).
export const STREET_W = 5.0;
export const GRADE = 0.13; // about 7.5 degrees, steep but walkable
const CTRL = [ [ - 6, 14 ], [ - 6, 26 ], [ - 3.5, 42 ], [ 2.5, 58 ], [ 8.5, 74 ], [ 10.5, 92 ] ];

const curve = new THREE.CatmullRomCurve3( CTRL.map( ( [ x, z ] ) => new THREE.Vector3( x, 0, z ) ), false, 'centripetal' );
const LEN = curve.getLength();
const N = Math.ceil( LEN / 0.5 );

export const SAMPLES = [];
for ( let i = 0; i <= N; i ++ ) {

	const u = i / N;
	const p = curve.getPointAt( u );
	const t = curve.getTangentAt( u );
	SAMPLES.push( { x: p.x, z: p.z, tx: t.x, tz: t.z, s: u * LEN } );

}

export const STREET = { length: LEN, belvedere: LEN - 12, passage: [ 36, 40 ] };

export function streetY( s ) {

	return - GRADE * Math.max( 0, s );

}

// Point, tangent and side normal on the lane at arc length s. Side +1 is n = (-tz, tx).
export function streetAt( s ) {

	const f = clamp( s / LEN, 0, 1 ) * N;
	const i = Math.min( N - 1, Math.floor( f ) );
	const a = SAMPLES[ i ], b = SAMPLES[ i + 1 ];
	const t = f - i;
	let tx = lerp( a.tx, b.tx, t ), tz = lerp( a.tz, b.tz, t );
	const l = Math.hypot( tx, tz );
	tx /= l; tz /= l;
	return { x: lerp( a.x, b.x, t ), z: lerp( a.z, b.z, t ), tx, tz, nx: - tz, nz: tx, y: streetY( s ) };

}

export function nearestStreet( x, z ) {

	let best = Infinity, bi = 0;
	for ( let i = 0; i < SAMPLES.length; i ++ ) {

		const a = SAMPLES[ i ];
		const d = ( a.x - x ) ** 2 + ( a.z - z ) ** 2;
		if ( d < best ) {

			best = d; bi = i;

		}

	}

	const a = SAMPLES[ bi ];
	const dx = x - a.x, dz = z - a.z;
	const along = dx * a.tx + dz * a.tz;
	const lat = - dx * a.tz + dz * a.tx;
	return { s: a.s + along, lat, dist: Math.sqrt( best ) };

}

// A real plan (osmtown.js) can take over ground height and walkability. Code that builds a piece
// in its own local frame (the reused church and tower) runs inside inLocal(), which keeps the old
// flat-piazza ground for its contact shading.
let plan = null, localDepth = 0;
export function setPlan( p ) {

	plan = p;

}

export function inLocal( fn ) {

	localDepth ++;
	try {

		fn();

	} finally {

		localDepth --;

	}

}

export function groundY( x, z ) {

	if ( plan && ! localDepth ) return plan.groundY( x, z );

	if ( z > PIAZZA.z1 ) return streetY( nearestStreet( x, z ).s );
	// Church steps: three treads of 0.16 m, guessed.
	if ( x > - 5 && x < 5 && z < - 11.6 && z > - 14.6 ) {

		return 0.16 * Math.min( 3, Math.ceil( ( - 11.6 - z ) / 0.8 ) );

	}

	return 0;

}

// Round obstacles (barrels, benches) added by the town builder.
export const OBSTACLES = [];

export function walkable( x, z ) {

	if ( plan ) return plan.walkable( x, z );

	for ( const o of OBSTACLES ) {

		if ( ( x - o.x ) ** 2 + ( z - o.z ) ** 2 < o.r * o.r ) return false;

	}

	const P = PIAZZA, m = 0.45;
	if ( x > P.x0 + m && x < P.x1 - m && z > P.z0 + 0.45 && z < P.z1 - m ) {

		const fx = x - FOUNTAIN.x, fz = z - FOUNTAIN.z;
		return fx * fx + fz * fz > ( FOUNTAIN.r + 0.35 ) ** 2;

	}

	if ( z > P.z1 - 1.5 ) {

		const q = nearestStreet( x, z );
		const half = q.s > STREET.belvedere ? 4.1 : STREET_W / 2 - 0.45;
		return q.s > - 2 && q.s < LEN - 0.7 && Math.abs( q.lat ) < half;

	}

	return false;

}
