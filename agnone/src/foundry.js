// The bell founders' works, about 1870: the workshop on the ground floor of the founders' town house,
// behind a wide arched door. Inside, a clay mould sunk in a pit at the foot of a wood-fired furnace,
// with its chimney up through the house. Outside, finished bells, one hung on a timber frame to test
// its note, firewood and a cart at the door. No people.
//
// What is known and what is not (the map card and the stop card say the same): the works were in the
// old town, under the family's house, until the fire of March 12, 1950 (proven). This block is likely.
// The door, the room and everything in it are guessed, from how the method is described for the period.

import * as THREE from 'three';
import { C, M, mul, box, extrude } from './town.js';
import { OBSTACLES } from './layout.js';

const bellShape = ( () => {

	// a bell's outline, radius against height, for a bell one unit tall: lip, waist, shoulder, crown
	const pts = [ [ 0.02, 0.0 ], [ 0.5, 0.0 ], [ 0.54, 0.04 ], [ 0.5, 0.12 ], [ 0.42, 0.3 ], [ 0.36, 0.5 ], [ 0.33, 0.7 ], [ 0.32, 0.85 ], [ 0.27, 0.95 ], [ 0.15, 1.0 ], [ 0.0, 1.0 ] ];
	return pts.map( ( [ r, h ] ) => new THREE.Vector2( r, h ) );

} )();

function bell( B, F, h, tint = C( '#ffffff' ) ) {

	B.add( new THREE.LatheGeometry( bellShape, 20 ).scale( h, h, h ), 'bronze', F, tint );
	// the crown loops it hangs by
	B.add( new THREE.TorusGeometry( 0.09 * h, 0.025 * h, 5, 10 ), 'bronze', mul( F, M( 0, 1.05 * h, 0 ) ), tint );

}

function logs( B, L, x0, y0, z0, w, d, h ) {

	// split logs stacked along x, ends toward the street
	const r = 0.085;
	const cols = Math.max( 1, Math.floor( w / ( 2 * r + 0.01 ) ) ), rows = Math.max( 1, Math.floor( h / ( 2 * r ) ) );
	const tints = [ C( '#a07c58' ), C( '#8e6c4a' ), C( '#b08a62' ) ];
	for ( let j = 0; j < rows; j ++ ) for ( let i = 0; i < cols; i ++ ) {

		if ( j === rows - 1 && ( i * 7 + j ) % 3 === 0 ) continue;
		const x = x0 + r + i * ( 2 * r + 0.01 ) + ( j % 2 ) * r * 0.5;
		B.add( new THREE.CylinderGeometry( r, r * 0.95, d, 6 ), 'wood', L( M( x, y0 + r + j * 2 * r * 0.93, z0 + d / 2, 0, Math.PI / 2 ) ), tints[ ( i + j ) % 3 ] );

	}

}

// B: the tiled builder. a: the start of the front piece, R: along it, n: out of the wall, W: its width.
// fy: the workshop floor, at the ground by the door. top: the house's eave. inBuilding(x, z) tests the
// block. heightAt(x, z) is the ground. Returns the arch (for the facade), the room for walking and
// ground height, and the front for the stop.
export function foundry( B, { a, R, n, W, fy, top, inBuilding, heightAt } ) {

	const F = new THREE.Matrix4().makeBasis( new THREE.Vector3( R.x, 0, R.z ), new THREE.Vector3( 0, 1, 0 ), new THREE.Vector3( n.x, 0, n.z ) ).setPosition( a.x, 0, a.z );
	const L = ( m ) => mul( F, m );
	const world = ( u, v ) => ( { x: a.x + R.x * u + n.x * v, z: a.z + R.z * u + n.z * v } );
	const cx = W / 2;
	const aw = 3.4, ax0 = cx - aw / 2, ax1 = cx + aw / 2, ys = fy + 2.5, ay = ys + aw / 2;

	// the room: as wide and deep as the block allows, up to 8 by 7 m
	const rx0 = Math.max( 0.6, cx - 4 ), rx1 = Math.min( W - 0.6, cx + 4 );
	let d = 7;
	const fits = ( dd ) => [ rx0 + 0.3, cx, rx1 - 0.3 ].every( ( u ) => {

		const p = world( u, - dd - 0.6 );
		return inBuilding( p.x, p.z );

	} );
	while ( d > 5 && ! fits( d ) ) d -= 0.5;
	const back = - 0.4 - d, ceil = fy + 3.6;
	const room = C( '#a89880' ), warm = C( '#c8a080' ), earth = C( '#7a6650' );

	// floor of beaten earth around the pit, walls, ceiling
	const pw = 2.3, pz1 = back + 1.5 + 0.35 + pw, pz0 = back + 1.5 + 0.35, px0 = cx - pw / 2, px1 = cx + pw / 2, pd = 1.0;
	const slab = ( u0, u1, v0, v1 ) => {

		if ( u1 - u0 > 0.01 && v1 - v0 > 0.01 ) B.add( box( u1 - u0, 0.3, v1 - v0 ), 'dirt', L( M( ( u0 + u1 ) / 2, fy - 0.15, ( v0 + v1 ) / 2 ) ), earth );

	};
	slab( rx0, rx1, pz1, 0 );
	slab( rx0, rx1, back, pz0 );
	slab( rx0, px0, pz0, pz1 );
	slab( px1, rx1, pz0, pz1 );
	const wall = ( u, v, w, h, dd, y, t = room ) => B.add( box( w, h, dd ), 'plasterA', L( M( u, y, v ) ), t );
	wall( rx0 - 0.15, ( back - 0.4 ) / 2, 0.3, ceil - fy + 0.6, - 0.4 - back, ( fy + ceil ) / 2 );
	wall( rx1 + 0.15, ( back - 0.4 ) / 2, 0.3, ceil - fy + 0.6, - 0.4 - back, ( fy + ceil ) / 2 );
	wall( cx, back - 0.15, rx1 - rx0 + 0.6, ceil - fy + 0.6, 0.3, ( fy + ceil ) / 2, warm );
	B.add( box( rx1 - rx0 + 0.6, 0.3, - 0.45 - back ), 'wood', L( M( cx, ceil + 0.15, ( back - 0.45 ) / 2 ) ), C( '#6e5a44' ) );
	for ( let u = rx0 + 0.6; u < rx1; u += 1.2 ) B.add( box( 0.22, 0.26, - back - 0.4 ), 'wood', L( M( u, ceil - 0.13, ( back - 0.4 ) / 2 ) ), C( '#5e4a36' ) );

	// the casting pit: stone sides, earth at the bottom, and the clay mould over its brick core
	const pitWall = ( u, v, w, dd ) => B.add( box( w, pd, dd ), 'stoneB', L( M( u, fy - pd / 2, v ) ), C( '#8a7c6e' ) );
	pitWall( cx, pz0 + 0.1, pw, 0.2 );
	pitWall( cx, pz1 - 0.1, pw, 0.2 );
	pitWall( px0 + 0.1, ( pz0 + pz1 ) / 2, 0.2, pw );
	pitWall( px1 - 0.1, ( pz0 + pz1 ) / 2, 0.2, pw );
	B.add( box( pw, 0.2, pw ), 'dirt', L( M( cx, fy - pd - 0.1, ( pz0 + pz1 ) / 2 ) ), earth );
	const mh = 1.2;
	B.add( new THREE.LatheGeometry( bellShape.map( ( p ) => new THREE.Vector2( p.x * 1.12 + 0.03, p.y ) ), 20 ).scale( mh, mh, mh ), 'terracotta', L( M( cx, fy - pd, ( pz0 + pz1 ) / 2 ) ), C( '#7a6a5c' ) );
	// packed earth up the mould's sides, as it is rammed tight for the pour
	B.add( new THREE.CylinderGeometry( 0.62, 0.9, 0.5, 16 ), 'dirt', L( M( cx, fy - pd + 0.25, ( pz0 + pz1 ) / 2 ) ), earth );

	// the furnace at the pit's head: a stone body, its mouth glowing, a clay channel to the mould
	const fz0 = back, fz1 = back + 1.5, fw = 2.3;
	const stone = C( '#8c7e70' );
	B.add( box( fw, 2.0, 1.2 ), 'stoneA', L( M( cx, fy + 1.0, fz0 + 0.6 ) ), stone );
	B.add( box( 0.7, 2.0, 0.3 ), 'stoneA', L( M( cx - fw / 2 + 0.35, fy + 1.0, fz1 - 0.15 ) ), stone );
	B.add( box( 0.7, 2.0, 0.3 ), 'stoneA', L( M( cx + fw / 2 - 0.35, fy + 1.0, fz1 - 0.15 ) ), stone );
	B.add( box( fw - 1.4, 0.85, 0.3 ), 'stoneA', L( M( cx, fy + 1.575, fz1 - 0.15 ) ), stone );
	B.add( box( fw - 1.4, 0.3, 0.3 ), 'stoneA', L( M( cx, fy + 0.15, fz1 - 0.15 ) ), stone );
	B.add( new THREE.PlaneGeometry( fw - 1.4, 0.85 ), 'ember', L( M( cx, fy + 0.725, fz0 + 1.21 ) ) );
	B.add( new THREE.SphereGeometry( fw / 2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2 ).scale( 1, 0.5, 0.65 ), 'stoneA', L( M( cx, fy + 2.0, fz0 + 0.75 ) ), stone );
	B.add( box( 0.24, 0.12, pz0 - fz1 + 0.2 ), 'terracotta', L( M( cx, fy + 0.2, ( fz1 + pz0 ) / 2 ) ), C( '#a07058' ) );
	// the chimney, up through the house and out above its roof
	const chTop = top + 2.8;
	B.add( box( 0.9, chTop - fy - 2.3, 0.9 ), 'stoneA', L( M( cx, ( fy + 2.3 + chTop ) / 2, fz0 + 0.55 ) ), stone );
	B.add( box( 1.1, 0.2, 1.1 ), 'stoneA', L( M( cx, chTop + 0.1, fz0 + 0.55 ) ), stone );
	// firewood by the furnace
	logs( B, L, rx1 - 1.6, fy, fz0 + 0.1, 1.3, 1.0, 1.1 );

	// the door: an ashlar arch, its two leaves swung back inside
	const ring = new THREE.Shape();
	ring.moveTo( ax0 - 0.35, fy ); ring.lineTo( ax0 - 0.35, ys ); ring.absarc( cx, ys, aw / 2 + 0.35, Math.PI, 0, true );
	ring.lineTo( ax1 + 0.35, fy ); ring.lineTo( ax1, fy ); ring.lineTo( ax1, ys ); ring.absarc( cx, ys, aw / 2, 0, Math.PI, false ); ring.lineTo( ax0, fy );
	B.add( extrude( ring, 0.14, 16 ), 'ashlar', L( M( 0, 0, 0 ) ), C( '#e6dccb' ) );
	for ( const s of [ - 1, 1 ] ) {

		const u = s < 0 ? ax0 + 0.06 : ax1 - 0.06;
		B.add( box( 0.08, ys - fy, aw / 2 - 0.05 ), 'wood', L( M( u, ( fy + ys ) / 2, - 0.45 - aw / 4 ) ), C( '#8e6e4c' ) );

	}

	// outside: how far the street runs before the next house
	let free = 2;
	while ( free < 9 ) {

		const p = world( cx, free + 0.8 );
		if ( inBuilding( p.x, p.z ) ) break;
		free += 0.5;

	}

	const yaw = Math.atan2( R.x, R.z );
	const put = ( u, v ) => world( u, v );
	// the testing frame, a bell hung from its beam
	const fv = Math.min( 2.0, free - 0.6 );
	const postA = put( ax0 - 4.6, fv ), postB = put( ax0 - 2.2, fv );
	const ga = heightAt( postA.x, postA.z ), gb = heightAt( postB.x, postB.z ), gm = Math.max( ga, gb );
	for ( const [ p, g ] of [ [ postA, ga ], [ postB, gb ] ] ) {

		B.add( box( 0.2, gm + 2.7 - g, 0.2 ), 'wood', M( p.x, ( g + gm + 2.7 ) / 2, p.z, yaw ), C( '#8a6c4c' ) );
		OBSTACLES.push( { x: p.x, z: p.z, r: 0.35 } );

	}

	const mid = put( ax0 - 3.4, fv );
	B.add( box( 0.18, 0.2, 2.8 ), 'wood', M( mid.x, gm + 2.8, mid.z, yaw ), C( '#8a6c4c' ) );
	B.add( box( 0.04, 0.5, 0.04 ), 'iron', M( mid.x, gm + 2.45, mid.z ) );
	bell( B, M( mid.x, gm + 1.35, mid.z, yaw ), 0.95 );
	OBSTACLES.push( { x: mid.x, z: mid.z, r: 0.75 } );
	// finished bells set down on timbers, three sizes
	const bv = Math.min( 3.8, free - 0.5 );
	[ [ ax0 - 4.3, 0.9 ], [ ax0 - 3.0, 0.62 ], [ ax0 - 2.0, 0.45 ] ].forEach( ( [ u, h ], i ) => {

		const p = put( u, bv ), g = heightAt( p.x, p.z );
		B.add( box( 0.12, 0.1, h * 1.3 ), 'wood', M( p.x, g + 0.05, p.z, yaw + 0.2 * i ), C( '#7c6246' ) );
		bell( B, M( p.x, g + 0.1, p.z, yaw + i ), h );
		OBSTACLES.push( { x: p.x, z: p.z, r: h * 0.6 + 0.2 } );

	} );
	// firewood stacked against the front, and a cart at the door
	const wp = put( ax0 - 0.85, 0.5 );
	logs( B, L, ax0 - 1.45, heightAt( wp.x, wp.z ), 0.05, 1.2, 0.9, 1.2 );
	for ( const p of [ put( ax0 - 1.1, 0.5 ), put( ax0 - 0.6, 0.5 ) ] ) OBSTACLES.push( { x: p.x, z: p.z, r: 0.55 } );
	const cartAt = put( ax1 + 2.1, Math.min( 1.7, free - 1.0 ) );
	return {
		cart: { x: cartAt.x, z: cartAt.z, ry: yaw },
		arch: { x0: ax0, x1: ax1, y0: fy, y1: ay },
		// the front, for the stop and its card (as the church fronts)
		front: { mx: world( cx, 0 ).x, mz: world( cx, 0 ).z, n: { x: n.x, z: n.z } },
		// where inside can be walked, and its floor
		room: {
			floor: fy,
			has( x, z ) {

				const u = ( x - a.x ) * R.x + ( z - a.z ) * R.z, v = ( x - a.x ) * n.x + ( z - a.z ) * n.z;
				if ( v > 0.05 || v < back ) return false;
				return v > - 0.45 ? u > ax0 + 0.25 && u < ax1 - 0.25 : u > rx0 && u < rx1;

			},
			open( x, z ) {

				const u = ( x - a.x ) * R.x + ( z - a.z ) * R.z, v = ( x - a.x ) * n.x + ( z - a.z ) * n.z;
				if ( v > - 0.45 ) return true;
				if ( u < rx0 + 0.3 || u > rx1 - 0.3 || v < back + 0.3 ) return false;
				// the door leaves, the pit, the furnace and its firewood
				if ( v > - 0.5 - aw / 2 && ( u < ax0 + 0.35 || u > ax1 - 0.35 ) ) return false;
				if ( u > px0 - 0.3 && u < px1 + 0.3 && v > pz0 - 0.3 && v < pz1 + 0.3 ) return false;
				if ( v < fz1 + 0.3 && ( ( u > cx - fw / 2 - 0.3 && u < cx + fw / 2 + 0.3 ) || u > rx1 - 1.9 ) ) return false;
				return true;

			},
		},
	};

}
