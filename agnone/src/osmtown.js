// Agnone on the real plan: building outlines and streets from OpenStreetMap (© OpenStreetMap
// contributors, ODbL), dressed in the same generated stone and plaster as the first slice.
//
// What is real and what is guessed, as the map card also says:
// - Outlines and streets: today's OSM plan, which is the medieval street net as it stands now, not
//   an 1800s survey. Where a street has no outline beside it, the houses are generated: "outline
//   guessed" (GUESSED_OUTLINES below).
// - Heights: from Terrain Tiles (data/agnone-heights.*), smoothed. Without them the ridge is guessed (heightAt).
//   Steps and terraces are guessed.
// - Floors, facades, colors, roofs: guessed, house by house.
// - Landmarks are placed from OSM outlines. Their fronts are generic forms, not surveyed.
// - Porta Maggiore at Largo Sabelli: place proven, form after a painting of 1667 and guessed. The
//   gate is gone today and the year it came down was not found.
// The walk is set about 1870 (YEAR): after the square was renamed in 1860, before the dragon
// fountain (1882) and before Santissima Trinita had a bell tower (1895).

import * as THREE from 'three';
import { Builder } from './builder.js';
import { mulberry32, smoothstep, lerp, clamp, fbm } from './util.js';
import { OBSTACLES, inLocal, setPlan } from './layout.js';
import { C, M, mul, box, extrude, archPath, rectPath, house, randomHouseStyle, tower, lantern, barrel, pot, crate, cart, woodBench, SPOTS } from './town.js';
import { foundry } from './foundry.js';

export const YEAR = 1870;
const NO_SHADOW = new Set( [ 'glass', 'water', 'grime', 'ivy' ] );
const FAR_MAT = 75;
const DETAIL_KEYS = new Set( [ 'iron', 'cloth', 'cord', 'leaves', 'flowers', 'ivy', 'bronze' ] );
export const GUESSED_OUTLINES = [];

// ---- heights (guessed): a ridge along the spine, highest at San Marco, falling away both sides ----
const SPINE = [ [ - 215, - 20 ], [ - 100, - 10 ], [ 0, 0 ], [ 88, - 18 ], [ 207, - 57 ], [ 286, - 94 ], [ 396, - 153 ], [ 518, - 223 ], [ 640, - 290 ] ];
const SPINE_H = [ 17, 8, 0, - 3, - 7, - 10, - 15, - 21, - 25 ];

function spineQuery( x, z ) {

	let best = Infinity, h = 0;
	for ( let i = 0; i < SPINE.length - 1; i ++ ) {

		const [ ax, az ] = SPINE[ i ], [ bx, bz ] = SPINE[ i + 1 ];
		const dx = bx - ax, dz = bz - az;
		const t = clamp( ( ( x - ax ) * dx + ( z - az ) * dz ) / ( dx * dx + dz * dz ), 0, 1 );
		const d = Math.hypot( x - ax - dx * t, z - az - dz * t );
		if ( d < best ) {

			best = d; h = lerp( SPINE_H[ i ], SPINE_H[ i + 1 ], t );

		}

	}

	return { d: best, h };

}

// Real heights, once loaded (setHeights), replace the guessed ridge. They are about 30 m data, so
// they are smoothed over a few meters around each point, and heights are given relative to the
// ground at Piazza Plebiscito (local 0, 0).
let REAL = null, BASE = 0;
export function setHeights( h ) {

	REAL = h;
	BASE = h ? h.raw( 0, 0 ) : 0;

}

export function heightBase() {

	return BASE;

}

export function realHeight( x, z ) {

	return REAL ? REAL.raw( x, z ) - BASE : null;

}

const SMOOTH = [ [ 0, 0, 0.4 ], [ 9, 0, 0.15 ], [ - 9, 0, 0.15 ], [ 0, 9, 0.15 ], [ 0, - 9, 0.15 ] ];

export function heightAt( x, z ) {

	if ( REAL ) {

		let h = 0;
		for ( const [ dx, dz, w ] of SMOOTH ) h += REAL.raw( x + dx, z + dz ) * w;
		return h - BASE;

	}

	const q = spineQuery( x, z );
	return q.h - 0.08 * q.d - 0.00025 * q.d * q.d + ( fbm( x / 40, z / 40, 2, 9 ) - 0.5 ) * 0.8;

}

// ---- small geometry helpers ----
function pointInPoly( x, z, pts ) {

	let inside = false;
	for ( let i = 0, j = pts.length - 1; i < pts.length; j = i ++ ) {

		const a = pts[ i ], b = pts[ j ];
		if ( ( a.z > z ) !== ( b.z > z ) && x < ( b.x - a.x ) * ( z - a.z ) / ( b.z - a.z ) + a.x ) inside = ! inside;

	}

	return inside;

}

// Buckets of buildings by 10 m cell, for "is this point inside a building" and "near a building".
class Grid {

	constructor( cell = 10 ) {

		this.cell = cell; this.map = new Map();

	}

	key( i, j ) {

		return i * 100003 + j;

	}

	insertBox( x0, z0, x1, z1, item ) {

		const c = this.cell;
		for ( let i = Math.floor( x0 / c ); i <= Math.floor( x1 / c ); i ++ ) for ( let j = Math.floor( z0 / c ); j <= Math.floor( z1 / c ); j ++ ) {

			const k = this.key( i, j );
			if ( ! this.map.has( k ) ) this.map.set( k, [] );
			this.map.get( k ).push( item );

		}

	}

	at( x, z ) {

		return this.map.get( this.key( Math.floor( x / this.cell ), Math.floor( z / this.cell ) ) ) || [];

	}

}

function polyBounds( pts ) {

	let x0 = Infinity, z0 = Infinity, x1 = - Infinity, z1 = - Infinity;
	for ( const p of pts ) {

		x0 = Math.min( x0, p.x ); x1 = Math.max( x1, p.x ); z0 = Math.min( z0, p.z ); z1 = Math.max( z1, p.z );

	}

	return { x0, z0, x1, z1 };

}

// Distance from a point to a polyline, with the nearest segment's direction.
function polyDist( x, z, pts ) {

	let best = Infinity;
	for ( let i = 0; i < pts.length - 1; i ++ ) {

		const a = pts[ i ], b = pts[ i + 1 ];
		const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
		const t = clamp( ( ( x - a.x ) * dx + ( z - a.z ) * dz ) / l2, 0, 1 );
		best = Math.min( best, Math.hypot( x - a.x - dx * t, z - a.z - dz * t ) );

	}

	return best;

}

const SHUTTERS = [ '#4f6b4a', '#3f5c66', '#6b4a32', '#8a7a5c', '#5a5a52', '#46604f' ];
const FRAMES = [ '#e9e2d4', '#cfc3ad', '#7a5a3c', '#5b4632' ];
const DOORS = [ '#5a3d28', '#6b4b30', '#4a3a2c', '#3f4a3a', '#6d5236' ];
// lime-wash in cream and ochre, and rarely (about 1 house in 8) a desaturated dusty rose
const LIMEWASH = [ '#f0cc92', '#f4d8a6', '#e8b46a', '#e0a65c', '#eec486', '#e6cc9c', '#f2d29c' ];
const ROSE = [ '#e6d2c0', '#e0cab6' ];
const STONE = [ '#ffffff', '#f4ece0', '#e4e2de', '#fff4e6' ];

function styleFor( rng ) {

	// most fronts are bare grey-brown local stone or cream and ochre lime-wash
	const r = rng(), plaster = r >= 0.45, rose = r >= 0.875;
	const pick = ( a ) => a[ Math.floor( rng() * a.length ) ];
	return {
		wall: plaster ? ( rng() < 0.8 ? 'plasterA' : 'plasterB' ) : ( rng() < 0.5 ? 'stoneA' : 'stoneB' ),
		tint: C( rose ? pick( ROSE ) : plaster ? pick( LIMEWASH ) : pick( STONE ) ),
		// each house its own rhythm: floor height, bay width, window size
		FH: 3.0 + rng() * 0.4, bay: 2.2 + rng() * 0.8, ww: 0.85 + rng() * 0.25, wh: 1.35 + rng() * 0.35,
		roof: rng() < 0.5 ? 'roofA' : 'roofB', roofTint: C( pick( [ '#ffffff', '#f0d8c8', '#e8c8b0', '#d8c8b8', '#f4e0cc' ] ) ),
		shutter: C( SHUTTERS[ Math.floor( rng() * SHUTTERS.length ) ] ),
		frame: C( FRAMES[ Math.floor( rng() * FRAMES.length ) ] ),
		door: C( DOORS[ Math.floor( rng() * DOORS.length ) ] ),
		plaster,
	};

}

// ---------------------------------------------------------------------------------------------
// One facade piece between a and b (outward normal n), from base to top: a wall with real openings,
// then frames, sills, shutters and doors. detail 2 near the walk, 1 farther off.
// ---------------------------------------------------------------------------------------------

const STONE_TRIM = C( '#e6dccb' );
// shop doors near the walk, where the coppersmiths' stop sets out copperware
const SHOPS = [];
// a keystone, narrow at the foot, a unit tall
const KEYSTONE = ( () => {

	const k = new THREE.Shape();
	k.moveTo( - 0.11, 0 ); k.lineTo( 0.11, 0 ); k.lineTo( 0.17, 1 ); k.lineTo( - 0.17, 1 ); k.lineTo( - 0.11, 0 );
	return k;

} )();
// a stone corbel under a balcony, in side view: flat on top, curving back into the wall
const CORBEL = ( () => {

	const k = new THREE.Shape();
	k.moveTo( 0, 0 ); k.lineTo( 0.5, 0 ); k.lineTo( 0.5, - 0.1 ); k.quadraticCurveTo( 0.12, - 0.12, 0, - 0.42 ); k.lineTo( 0, 0 );
	return k;

} )();
const FAR_GLASS = C( '#4a4d52' );

function facade( B, a, b, n, base, top, gfn, st, rng, detail, shopFront = false, wide = null ) {

	const W = Math.hypot( b.x - a.x, b.z - a.z );
	if ( W < 1.2 ) return;
	const R = { x: ( b.x - a.x ) / W, z: ( b.z - a.z ) / W };
	// frame: local x along the facade, y up, z out of the wall (outward normal)
	const F = new THREE.Matrix4().makeBasis( new THREE.Vector3( R.x, 0, R.z ), new THREE.Vector3( 0, 1, 0 ), new THREE.Vector3( n.x, 0, n.z ) ).setPosition( a.x, 0, a.z );
	const L = ( m ) => mul( F, m );
	const T = 0.4;
	const gRef = Math.max( gfn( 0 ), gfn( 1 ) );
	const g = ( x ) => gfn( clamp( x / W, 0, 1 ) );
	const FH = st.FH || 3.2, GH = 3.7, hw = ( st.ww || 1 ) / 2, wh = st.wh || 1.55;
	const floors = Math.max( 1, Math.floor( ( top - gRef - 0.6 - GH ) / FH ) + 1 );
	const nb = Math.max( 0, Math.floor( ( W - 0.7 ) / ( st.bay || 2.5 ) ) );
	const bayW = nb ? W / nb : W;
	const open = [];
	// a wide arched way in on the ground floor (the foundry's door): its own opening, no leaf
	if ( wide ) open.push( { kind: 'gate', x0: wide.x0, x1: wide.x1, y0: wide.y0, y1: wide.y1, arch: true } );
	const doorBay = nb ? Math.floor( rng() * nb ) : - 1;
	for ( let k = 0; k < nb; k ++ ) {

		const cx = bayW * ( k + 0.5 );
		const gk = Math.min( g( cx - 0.6 ), g( cx + 0.6 ) );
		const byWide = wide && cx + 1.0 > wide.x0 - 0.4 && cx - 1.0 < wide.x1 + 0.4;
		// ground floor: a door, a shop arch or a small barred window, only where the ground is near
		if ( ! byWide && gRef - gk < 1.4 && top - gk > 4.5 ) {

			const r = rng();
			// on the square and the corso most ground floors are shops (wooden doors), as the pack's trades
			if ( k === doorBay || ( ! shopFront && r < 0.25 ) ) open.push( { kind: 'door', x0: cx - 0.6, x1: cx + 0.6, y0: gk + 0.05, y1: gk + 2.5, arch: rng() < 0.5 } );
			else if ( r < ( shopFront ? 0.75 : 0.45 ) ) open.push( { kind: 'door', x0: cx - 0.85, x1: cx + 0.85, y0: gk + 0.05, y1: gk + 2.9, arch: true, shop: true } );
			else open.push( { kind: 'grille', x0: cx - 0.4, x1: cx + 0.4, y0: gk + 1.4, y1: gk + 2.3 } );

		}

		for ( let f = 1; f < floors; f ++ ) {

			const y0 = gRef + GH + ( f - 1 ) * FH + 0.75;
			if ( y0 + wh + 0.05 > top - 0.4 ) break;
			const balcony = f === 1 && k === doorBay && rng() < 0.5 && detail > 1;
			open.push( { kind: balcony ? 'balcony' : 'window', x0: cx - hw, x1: cx + hw, y0: balcony ? y0 - 0.7 : y0, y1: y0 + wh, f } );

		}

	}

	const s = new THREE.Shape();
	rectPath( s, 0, base, W, top );
	// away from the walk the openings are not cut: flat glass, doors and shutters sit on the wall
	const zz = ( z ) => ( detail > 1 ? z : 0.02 );
	if ( detail > 1 ) for ( const op of open ) {

		if ( op.arch ) s.holes.push( archPath( new THREE.Path(), op.x0, op.y0, op.x1, op.y1 - ( op.x1 - op.x0 ) / 2 ) );
		else rectPath( s.holes[ s.holes.push( new THREE.Path() ) - 1 ], op.x0, op.y0, op.x1, op.y1 );

	}

	const ao = ( p ) => {

		const zz = ( p.x - a.x ) * n.x + ( p.z - a.z ) * n.z;
		const gy = g( ( p.x - a.x ) * R.x + ( p.z - a.z ) * R.z );
		return lerp( 0.5, 1, smoothstep( - T, - 0.03, zz ) ) * lerp( 0.6, 1, smoothstep( 0, 1.6, p.y - gy ) );

	};

	B.add( extrude( s, T, 8 ), st.wall, L( M( 0, 0, - T ) ), st.tint, ao );

	// plinth of rubble stone along the foot, stepped to the ground
	const steps = Math.max( 1, Math.ceil( W / 3 ) );
	for ( let i = 0; i < steps; i ++ ) {

		const x0 = ( i / steps ) * W, x1 = ( ( i + 1 ) / steps ) * W;
		const gy = Math.max( g( x0 ), g( x1 ) );
		const cuts = open.some( ( op ) => ( op.kind === 'door' || op.kind === 'gate' ) && op.x1 > x0 && op.x0 < x1 );
		if ( ! cuts ) B.add( box( x1 - x0, gy + 0.6 - base, 0.06 ), 'stoneB', L( M( ( x0 + x1 ) / 2, ( gy + 0.6 + base ) / 2, 0.03 ) ), STONE_TRIM );

	}

	// an iron lantern bracket on some fronts along the square and the corso
	if ( shopFront && detail > 1 && W > 4 && rng() < 0.35 ) {

		const lx = W * ( rng() < 0.5 ? 0.15 : 0.85 );
		const p = new THREE.Vector3( lx, g( lx ) + 3.3, 0 ).applyMatrix4( F );
		lantern( B, p.x, p.y, p.z, Math.atan2( n.x, n.z ) );

	}

	// ivy on some house corners near the walk, flat on the wall and climbing from the ground
	if ( detail > 1 && W > 3 && rng() < 0.14 ) {

		const left = doorBay !== 0;
		const iw = 1.1 + rng() * 0.6, ih = 3.5 + rng() * 3.5;
		const ix = left ? 0.05 : W - iw - 0.05;
		const gy = Math.min( g( ix ), g( ix + iw ) ) - 0.1;
		B.add( new THREE.PlaneGeometry( iw, Math.min( ih, top - gy - 0.5 ) ), 'ivy', L( M( ix + iw / 2, gy + Math.min( ih, top - gy - 0.5 ) / 2, 0.05 ) ), C( '#ffffff' ) );

	}

	// cornice
	B.add( box( W + 0.1, 0.22, 0.32 ), st.plaster ? 'ashlar' : st.wall, L( M( W / 2, top - 0.11, 0.12 ) ), st.plaster ? STONE_TRIM : st.tint );

	for ( const op of open ) {

		// the wide arch is open: its stone ring and what lies behind are built with the foundry
		if ( op.kind === 'gate' ) continue;
		const w = op.x1 - op.x0, h = op.y1 - op.y0, mx = ( op.x0 + op.x1 ) / 2;
		if ( op.kind === 'door' ) {

			const leaf = new THREE.Shape();
			if ( op.arch ) archPath( leaf, op.x0, op.y0, op.x1, op.y1 - w / 2 );
			else rectPath( leaf, op.x0, op.y0, op.x1, op.y1 );
			B.add( new THREE.ShapeGeometry( leaf, detail > 1 ? 8 : 3 ), 'door', L( M( 0, 0, zz( - 0.3 ) ) ), op.shop ? C( '#7a6a58' ) : st.door );
			if ( op.shop && detail > 1 ) {

				// a shop front: two leaves of vertical wooden boards up to the spring, a glazed fanlight above
				const ys = op.y1 - w / 2, wt = C( [ '#b08a5c', '#9c7a50', '#a8865e', '#8e6e48' ][ Math.floor( rng() * 4 ) ] );
				const nbd = Math.max( 4, Math.round( w / 0.2 ) );
				for ( let i = 0; i < nbd; i ++ ) B.add( box( w / nbd - 0.015, ys - op.y0, 0.05 ), 'wood', L( M( op.x0 + ( i + 0.5 ) * ( w / nbd ), ( op.y0 + ys ) / 2, - 0.2 ) ), wt );
				for ( const yb of [ op.y0 + 0.4, ys - 0.35 ] ) B.add( box( w - 0.04, 0.12, 0.05 ), 'wood', L( M( mx, yb, - 0.16 ) ), wt );
				B.add( box( 0.04, ys - op.y0, 0.06 ), 'wood', L( M( mx, ( op.y0 + ys ) / 2, - 0.15 ) ), C( '#5a4430' ) );
				const fan = new THREE.Shape(); fan.moveTo( op.x1, ys ); fan.absarc( mx, ys, w / 2, 0, Math.PI, false ); fan.lineTo( op.x1, ys );
				B.add( new THREE.ShapeGeometry( fan, 8 ), 'glass', L( M( 0, 0, - 0.24 ) ) );
				B.add( new THREE.ShapeGeometry( fan, 8 ), 'door', L( M( 0, 0, - 0.32 ) ), C( '#1c1612' ) );
				for ( let i = 1; i < 4; i ++ ) B.add( box( 0.03, w / 2, 0.03 ), 'iron', L( M( mx + Math.cos( Math.PI * i / 4 ) * w / 4, ys + Math.sin( Math.PI * i / 4 ) * w / 4, - 0.2, 0, 0, Math.PI * i / 4 - Math.PI / 2 ) ) );

			}

			if ( detail > 1 ) {

				if ( op.arch ) B.add( extrude( archBandShape( op.y0, op.y1 - w / 2, w / 2, w / 2 + 0.2, mx ), 0.07, 10 ), 'ashlar', L( M( 0, 0, - 0.01 ) ), STONE_TRIM );
				else {

					B.add( box( w + 0.44, 0.26, 0.08 ), 'ashlar', L( M( mx, op.y1 + 0.13, 0.03 ) ), STONE_TRIM );
					// the jambs run down into the ground on its lower side, so on a slope they never stop short of it
					for ( const ex of [ op.x0 - 0.09, op.x1 + 0.09 ] ) {

						const jb = Math.min( op.y0, g( ex ) - 0.2 );
						B.add( box( 0.18, op.y1 - jb, 0.07 ), 'ashlar', L( M( ex, ( op.y1 + jb ) / 2, 0.025 ) ), STONE_TRIM );

					}

				}

				// the keystone at the crown: Agnone's stone portals of the 1800s carry one (proven;
				// carved dates and arms on some are left out)
				const kh = op.arch ? 0.36 : 0.4;
				B.add( extrude( KEYSTONE, 0.13, 1 ).scale( 1, kh, 1 ), 'ashlar', L( M( mx, op.arch ? op.y1 - 0.08 : op.y1 - 0.03, - 0.01 ) ), STONE_TRIM );
				if ( op.shop ) {

					const p = new THREE.Vector3( mx, op.y0, 0 ).applyMatrix4( F );
					SHOPS.push( { x: p.x, y: p.y, z: p.z, yaw: Math.atan2( n.x, n.z ), w } );

				}

				const gl = Math.min( g( op.x0 ), g( op.x1 ) );
				B.add( box( w + 0.3, Math.max( 0.12, op.y0 - gl + 0.2 ), 0.45 ), 'ashlar', L( M( mx, ( op.y0 + gl - 0.2 ) / 2 + 0.05, 0.1 ) ), STONE_TRIM );

			}

			continue;

		}

		if ( op.kind === 'grille' ) {

			B.add( new THREE.PlaneGeometry( w, h ), 'glass', L( M( mx, op.y0 + h / 2, zz( - 0.28 ) ) ), detail > 1 ? undefined : FAR_GLASS );
			if ( detail > 1 ) for ( let i = 1; i <= 3; i ++ ) B.add( box( 0.022, h, 0.022 ), 'iron', L( M( op.x0 + ( w * i ) / 4, op.y0 + h / 2, - 0.1 ) ) );
			continue;

		}

		const zg = zz( - 0.24 );
		// far glass sits flush and would mirror the pale sky: darker, as if set back in the wall
		B.add( new THREE.PlaneGeometry( w, h ), 'glass', L( M( mx, op.y0 + h / 2, zg ) ), detail > 1 ? undefined : FAR_GLASS );
		B.add( box( w + 0.22, 0.08, 0.24 ), 'ashlar', L( M( mx, op.y0 - 0.04, 0.05 ) ), STONE_TRIM );
		if ( detail < 2 ) {

			// a far window, in flat pieces only (four corners each): the sill, and shutters, closed on
			// some and open flat against the wall on most, in the same colors as near the walk. One
			// draw from rng, as before, so the houses stay the same.
			const r = rng();
			if ( r < 0.3 ) B.add( new THREE.PlaneGeometry( w, h ), 'wood', L( M( mx, op.y0 + h / 2, 0.04 ) ), st.shutter );
			else if ( r < 0.85 ) for ( const sx of [ - 1, 1 ] ) B.add( new THREE.PlaneGeometry( w / 2, h ), 'wood', L( M( mx + sx * ( w * 0.75 + 0.06 ), op.y0 + h / 2, 0.03 ) ), st.shutter );
			continue;

		}

		const ft = 0.06;
		B.add( box( w, ft, 0.07 ), 'wood', L( M( mx, op.y1 - ft / 2, zg ) ), st.frame );
		B.add( box( ft, h, 0.07 ), 'wood', L( M( op.x0 + ft / 2, op.y0 + h / 2, zg ) ), st.frame );
		B.add( box( ft, h, 0.07 ), 'wood', L( M( op.x1 - ft / 2, op.y0 + h / 2, zg ) ), st.frame );
		B.add( box( 0.045, h, 0.06 ), 'wood', L( M( mx, op.y0 + h / 2, zg ) ), st.frame );
		if ( st.plaster ) B.add( box( w + 0.3, 0.18, 0.05 ), 'ashlar', L( M( mx, op.y1 + 0.09, 0.02 ) ), STONE_TRIM );
		// shutters: open flat against the wall, or closed
		const r = rng();
		if ( r < 0.7 ) {

			for ( const sx of [ - 1, 1 ] ) B.add( box( w / 2, h, 0.04 ), 'wood', L( M( mx + sx * ( w * 0.75 + 0.03 ), op.y0 + h / 2, 0.03 ) ), st.shutter );

		} else if ( r < 0.85 ) {

			B.add( box( w, h, 0.04 ), 'wood', L( M( mx, op.y0 + h / 2, zz( - 0.06 ) + 0.02 ) ), st.shutter );

		}

		if ( op.kind === 'balcony' ) {

			const bw = w + 0.8, bd = 0.6, y = op.y0 - 0.05;
			B.add( box( bw, 0.1, bd ), 'ashlar', L( M( mx, y - 0.05, bd / 2 ) ), STONE_TRIM );
			// two stone corbels carry the slab (likely for the time: stone balconies on brackets)
			for ( const sx of [ - 1, 1 ] ) B.add( extrude( CORBEL, 0.14, 4 ), 'ashlar', L( M( mx + sx * ( bw / 2 - 0.3 ) + 0.07, y - 0.1, 0, - Math.PI / 2 ) ), STONE_TRIM );
			B.add( box( bw, 0.03, 0.035 ), 'iron', L( M( mx, y + 0.98, bd - 0.03 ) ) );
			for ( const sx of [ - 1, 1 ] ) B.add( box( 0.03, 0.03, bd ), 'iron', L( M( mx + sx * ( bw / 2 - 0.02 ), y + 0.98, bd / 2 ) ) );
			// bars as thin flat strips: a sixth of the triangles of boxes, the same from the street
			const bar = new THREE.PlaneGeometry( 0.016, 0.98 );
			const sideBar = { '-1': bar.clone().rotateY( - Math.PI / 2 ), 1: bar.clone().rotateY( Math.PI / 2 ) };
			for ( let x = mx - bw / 2 + 0.03; x <= mx + bw / 2; x += 0.13 ) B.add( bar, 'iron', L( M( x, y + 0.49, bd - 0.03 ) ) );
			for ( const sx of [ - 1, 1 ] ) for ( let z = 0.12; z < bd - 0.05; z += 0.13 ) B.add( sideBar[ sx ], 'iron', L( M( mx + sx * ( bw / 2 - 0.02 ), y + 0.49, z ) ) );
			const p = new THREE.Vector3( mx - bw / 2 + 0.3, y, bd * 0.5 ).applyMatrix4( F );
			if ( rng() < 0.75 ) pot( B, p.x, p.y, p.z, 0.9, rng() < 0.6 ? 'flowers' : 'leaves', rng() * 3 );

		}

	}

}

function archBandShape( y0, ys, ri, ro, cx ) {

	const s = new THREE.Shape();
	s.moveTo( cx - ro, y0 ); s.lineTo( cx - ro, ys );
	s.absarc( cx, ys, ro, Math.PI, 0, true );
	s.lineTo( cx + ro, y0 ); s.lineTo( cx + ri, y0 ); s.lineTo( cx + ri, ys );
	s.absarc( cx, ys, ri, 0, Math.PI, false );
	s.lineTo( cx - ri, y0 );
	return s;

}

// ---------------------------------------------------------------------------------------------
// Roof over any outline: eaves all round, slopes rising inward, a cap over the middle (hidden from
// the street). The inset ring uses mitred offsets, limited so thin parts do not fold over.
// ---------------------------------------------------------------------------------------------

// One house's own body above the block's low core: side walls, a back wall and a pitched roof with
// eaves, D deep behind its front, from low up to its own eave height top. Neighbors at other heights
// give the stepped roofline of a real street.
function houseCap( B, a, b, n, low, top, D, st, rng ) {

	const W = Math.hypot( b.x - a.x, b.z - a.z );
	if ( W < 1.2 ) return null;
	const R = { x: ( b.x - a.x ) / W, z: ( b.z - a.z ) / W };
	const F = new THREE.Matrix4().makeBasis( new THREE.Vector3( R.x, 0, R.z ), new THREE.Vector3( 0, 1, 0 ), new THREE.Vector3( n.x, 0, n.z ) ).setPosition( a.x, 0, a.z );
	// a low hipped tile roof, about 22 degrees: tiles slope to every side, so a taller house beside
	// a lower one shows tiles, not a tall gable wedge. The ridge runs along the longer side, and the
	// rise comes from the shorter one, so a narrow house never gets a steep spire.
	const tan = Math.tan( 0.385 );
	const o = 0.45, e = 0.25;
	const x0 = - e, x1 = W + e, zf = o, zb = - D - e;
	const hw = Math.min( x1 - x0, zf - zb ) / 2;
	const yE = top + 0.05 - 0.35 * tan, ridge = yE + hw * tan;
	// side walls and the back wall, from the block's low core up to this house's eave
	if ( top > low ) {

		const quads = [
			// wound to face out of the house: the left end faces -x, the right end +x
			[ [ 0, low, - D ], [ 0, low, 0 ], [ 0, top, 0 ], [ 0, top, - D ] ],
			[ [ W, low, 0 ], [ W, low, - D ], [ W, top, - D ], [ W, top, 0 ] ],
			[ [ W, low, - D ], [ 0, low, - D ], [ 0, top, - D ], [ W, top, - D ] ],
		];
		const wall = [];
		for ( const q of quads ) wall.push( q[ 0 ], q[ 1 ], q[ 2 ], q[ 0 ], q[ 2 ], q[ 3 ] );
		const wg = new THREE.BufferGeometry();
		wg.setAttribute( 'position', new THREE.Float32BufferAttribute( wall.flat(), 3 ) );
		wg.computeVertexNormals();
		B.add( wg, st.wall, F, st.tint );

	}

	// roof: eaves overhang the front by 0.45 m and the ends and back by 0.25 m
	const P = ( x, y, z ) => [ x, y, z ];
	const fl = P( x0, yE, zf ), fr = P( x1, yE, zf ), bl = P( x0, yE, zb ), br = P( x1, yE, zb );
	let rp;
	if ( x1 - x0 >= zf - zb ) {

		// ridge along the street
		const zr = ( zf + zb ) / 2, rl = P( x0 + hw, ridge, zr ), rr = P( x1 - hw, ridge, zr );
		rp = [ fl, fr, rr, fl, rr, rl, br, bl, rl, br, rl, rr, bl, fl, rl, fr, br, rr ];

	} else {

		// a narrow house: ridge from front to back
		const xr = ( x0 + x1 ) / 2, rf = P( xr, ridge, zf - hw ), rb = P( xr, ridge, zb + hw );
		rp = [ bl, fl, rf, bl, rf, rb, fr, br, rb, fr, rb, rf, fl, fr, rf, br, bl, rb ];

	}

	const rg = new THREE.BufferGeometry();
	rg.setAttribute( 'position', new THREE.Float32BufferAttribute( rp.flat(), 3 ) );
	rg.computeVertexNormals();
	B.add( rg, st.roof, F, st.roofTint );
	// eave board under the front overhang
	// the eave's edge in tile, so from the street it reads as the roof's edge, not a dark board
	B.add( box( W + 2 * e, 0.16, 0.5 ), st.roof, mul( F, M( W / 2, yE - 0.06, o / 2 - 0.02 ) ), st.roofTint );
	// a chimney on some roofs
	if ( rng() < 0.35 ) {

		const cx = W * ( 0.3 + rng() * 0.4 ), cz = - D * ( 0.35 + rng() * 0.3 );
		B.add( box( 0.6, 1.8, 0.6 ), st.plaster ? st.wall : 'stoneB', mul( F, M( cx, ridge - 0.1, cz ) ), st.tint );
		B.add( box( 0.8, 0.1, 0.8 ), 'stoneB', mul( F, M( cx, ridge + 0.85, cz ) ), STONE_TRIM );
		return new THREE.Vector3( cx, ridge + 0.95, cz ).applyMatrix4( F );

	}

	return null;

}

function offsetRing( pts, d ) {

	const n = pts.length, out = [];
	for ( let i = 0; i < n; i ++ ) {

		const p = pts[ ( i - 1 + n ) % n ], c = pts[ i ], q = pts[ ( i + 1 ) % n ];
		let ax = c.x - p.x, az = c.z - p.z, bx = q.x - c.x, bz = q.z - c.z;
		const la = Math.hypot( ax, az ) || 1, lb = Math.hypot( bx, bz ) || 1;
		ax /= la; az /= la; bx /= lb; bz /= lb;
		// outward normals of the two edges
		const n1x = az, n1z = - ax, n2x = bz, n2z = - bx;
		let mx = n1x + n2x, mz = n1z + n2z;
		const ml = Math.hypot( mx, mz ) || 1;
		mx /= ml; mz /= ml;
		const k = Math.min( 2.0, 1 / Math.max( 0.25, mx * n1x + mz * n1z ) );
		// an inset corner moves no farther than a third of its shorter edge, so narrow parts do not fold over
		const move = d < 0 ? Math.max( d * k, - Math.min( la, lb ) / 3 ) : d * k;
		out.push( { x: c.x + mx * move, z: c.z + mz * move } );

	}

	return out;

}

function roof( B, pts, top, area, perim, key, tint, eaveOut = 0.45 ) {

	const pitch = 0.38;
	const inset = Math.min( 3.6, Math.max( 0.8, ( 1.6 * area ) / perim ) );
	const eave = offsetRing( pts, eaveOut );
	const inner = offsetRing( pts, - inset );
	const yE = top - eaveOut * Math.tan( pitch ) + 0.1, yI = top + inset * Math.tan( pitch ) + 0.1;
	const pos = [];
	for ( let i = 0; i < pts.length; i ++ ) {

		const j = ( i + 1 ) % pts.length;
		const a = eave[ i ], b = eave[ j ], c = inner[ j ], d = inner[ i ];
		pos.push( a.x, yE, a.z, d.x, yI, d.z, b.x, yE, b.z, b.x, yE, b.z, d.x, yI, d.z, c.x, yI, c.z );

	}

	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
	g.computeVertexNormals();
	B.add( g, key, new THREE.Matrix4(), tint );
	// cap
	const contour = inner.map( ( p ) => new THREE.Vector2( p.x, - p.z ) );
	const tris = THREE.ShapeUtils.triangulateShape( contour, [] );
	const cp = [];
	for ( const [ i, j, k ] of tris ) for ( const v of [ i, j, k ] ) cp.push( inner[ v ].x, yI, inner[ v ].z );
	if ( cp.length ) {

		const cg = new THREE.BufferGeometry();
		cg.setAttribute( 'position', new THREE.Float32BufferAttribute( cp, 3 ) );
		cg.computeVertexNormals();
		B.add( cg, key, new THREE.Matrix4(), tint );

	}

}

// A reused generic piece (church front, tower) placed in its own frame: T maps the piece's local
// coordinates into the town. Its contact shading is worked out in the local frame.
function framed( B, T ) {

	const Ti = T.clone().invert();
	const v = new THREE.Vector3();
	return {
		add( geo, key, m = new THREE.Matrix4(), tint, ao ) {

			B.add( geo, key, new THREE.Matrix4().multiplyMatrices( T, m ), tint, ao ? ( p, nn ) => ao( v.copy( p ).applyMatrix4( Ti ), nn ) : null );

		},
	};

}

function placeAt( x, y, z, n, scale ) {

	return new THREE.Matrix4().compose( new THREE.Vector3( x, y, z ), new THREE.Quaternion().setFromAxisAngle( new THREE.Vector3( 0, 1, 0 ), Math.atan2( n.x, n.z ) ), new THREE.Vector3( scale, scale, scale ) );

}

// The town is built in 60 m tiles, one merged mesh per material per tile, so the camera and the
// shadow pass each skip the tiles they cannot see. A piece goes to the tile under its center.
class Tiled {

	// Small pieces (frames, shutters, sills, bars, pots, laundry) go to a second set of tiles that is
	// drawn only near the camera: the level of detail. Glass and doors stay with the walls so far
	// fronts keep their windows.
	constructor( size ) {

		this.size = size; this.maps = { base: new Map(), detail: new Map() };
		this.v = new THREE.Vector3(); this.sz = new THREE.Vector3(); this.sc = new THREE.Vector3();

	}

	at( x, z, lod ) {

		const map = this.maps[ lod ];
		const k = Math.floor( x / this.size ) * 100003 + Math.floor( z / this.size );
		if ( ! map.has( k ) ) map.set( k, new Builder() );
		return map.get( k );

	}

	add( geo, key, m = new THREE.Matrix4(), tint, ao ) {

		if ( ! geo.boundingBox ) geo.computeBoundingBox();
		const c = geo.boundingBox.getCenter( this.v ).applyMatrix4( m );
		this.sc.setFromMatrixScale( m );
		const size = geo.boundingBox.getSize( this.sz ).length() * Math.max( this.sc.x, this.sc.y, this.sc.z );
		const lod = key !== 'glass' && key !== 'door' && ( size < 2.0 || DETAIL_KEYS.has( key ) ) ? 'detail' : 'base';
		this.at( c.x, c.z, lod ).add( geo, key, m, tint, ao );

	}

	async build( materials, step ) {

		const group = new THREE.Group();
		const all = [ ...this.maps.base, ...this.maps.detail ].length;
		let done = 0;
		for ( const lod of [ 'base', 'detail' ] ) for ( const [ k, b ] of this.maps[ lod ] ) {

			await step( ( done ++ ) / all );
			const tile = b.build( materials, { freeAfterUpload: true } );
			const i = Math.round( k / 100003 ), j = k - i * 100003;
			tile.userData.c = { x: ( i + 0.5 ) * this.size, z: ( j + 0.5 ) * this.size };
			tile.userData.lod = lod;
			group.add( tile );

		}

		return group;

	}

}

// ---------------------------------------------------------------------------------------------

// step( stage, fraction ) is awaited between pieces of work, so the page can paint its progress
// and never blocks for long. draw sets the draw and shadow distances (see cull).
export async function buildOsmTown( materials, plan, { step = async () => {}, draw = {}, laneDetail = false } = {} ) {

	const DRAW = { base: 280, detail: 120, castBase: 150, castDetail: 70, ...draw };

	const B = new Tiled( 90 );
	const rng = mulberry32( 18701 );
	OBSTACLES.length = 0;
	GUESSED_OUTLINES.length = 0;
	for ( const k of Object.keys( SPOTS ) ) SPOTS[ k ].length = 0;
	SHOPS.length = 0;
	// pieces that read the ground (cart, bench, contact shading) use the plan's ground while building
	setPlan( { groundY: heightAt, walkable: () => true } );
	const { buildings, streets } = plan;

	// the walk: route streets, used to decide where facades get full detail
	// (and the lanes the walk takes from the square up to San Marco and down through the Ripa to the foundry)
	const LANES = /Garibaldi|Largo Barbieri|Via F\. Marinelli|Via Alfieri|Salita Martisciano|Salita San Felice|Vico Mancinelli|Via Poerio|Via San Marco|Vico Porta Berardinelli|Via Montebello|Via Baldassarre Labanca/;
	const route = streets.filter( ( s ) => /Vittorio Emanuele|Plebiscito|Sabelli|Pietro Micca/.test( s.name ) || LANES.test( s.name ) );
	const routeDist = ( x, z ) => {

		let d = Infinity;
		for ( const s of route ) d = Math.min( d, polyDist( x, z, s.pts ) );
		return d;

	};
	// how near the walk a front is, for church fronts and gap filling: the corso and the square only.
	// For detail, High adds the fronts right on the lanes; Phone and Lite keep the lanes plainer,
	// which holds the phone's memory where it was.
	const ripa = ( s ) => LANES.test( s.name );
	const corsoDist = ( x, z ) => {

		let d = Infinity;
		for ( const s of route ) if ( ! ripa( s ) ) d = Math.min( d, polyDist( x, z, s.pts ) );
		return d;

	};
	const detailDist = ! laneDetail ? corsoDist : ( x, z ) => {

		let d = corsoDist( x, z );
		for ( const s of route ) if ( ripa( s ) ) d = Math.min( d, polyDist( x, z, s.pts ) + 25 );
		return d;

	};

	// ---- buildings: an index for walking and gap filling ----
	const grid = new Grid( 10 );
	for ( const b of buildings ) {

		b.box = polyBounds( b.pts );
		grid.insertBox( b.box.x0, b.box.z0, b.box.x1, b.box.z1, b );

	}

	const inBuilding = ( x, z ) => grid.at( x, z ).some( ( b ) => x >= b.box.x0 && x <= b.box.x1 && z >= b.box.z0 && z <= b.box.z1 && pointInPoly( x, z, b.pts ) );

	const named = ( re ) => buildings.find( ( b ) => re.test( b.name ) );
	const emidio = named( /Emidio/ ), marco = named( /San Marco/ );
	// ---- churches: a front on the edge that faces the open street ----
	const pickFront = ( b, toward ) => {

		if ( ! b ) return;
		// pick the edge whose outside is most open (farthest from other buildings) and long enough
		let best = null;
		for ( let i = 0; i < b.pts.length; i ++ ) {

			const a = b.pts[ i ], c = b.pts[ ( i + 1 ) % b.pts.length ];
			const len = Math.hypot( c.x - a.x, c.z - a.z );
			if ( len < 6 ) continue;
			const n = { x: ( c.z - a.z ) / len, z: - ( c.x - a.x ) / len };
			const mx = ( a.x + c.x ) / 2, mz = ( a.z + c.z ) / 2;
			let open = 0;
			for ( const d of [ 3, 6, 10, 15 ] ) if ( ! inBuilding( mx + n.x * d, mz + n.z * d ) ) open ++;
			// a church front is usually a short end, toward the street it is entered from
			let score = open * 10 - Math.abs( len - 14 ) * 0.6 - corsoDist( mx, mz ) * 0.4;
			// where the sources name the square a front opens on, face it
			if ( toward ) {

				const tl = Math.hypot( toward.x - mx, toward.z - mz ) || 1;
				score += ( ( n.x * ( toward.x - mx ) + n.z * ( toward.z - mz ) ) / tl ) * 40;

			}
			if ( ! best || score > best.score ) best = { a, c, len, n, mx, mz, score };

		}

		return best;

	};

	const placeFront = ( best, kind, towerOpt ) => {

		if ( ! best ) return null;
		const FW = kind === 'emidio' ? 14 : 13;
		const s = Math.min( 1.0, ( best.len + 1 ) / ( FW + 0.5 ) );
		const gy = Math.min( heightAt( best.a.x, best.a.z ), heightAt( best.c.x, best.c.z ) );
		// each front is built in its own frame: outer face at z = 0 facing +z, centered, ground 0
		const T = placeAt( best.mx + best.n.x * 0.15, gy, best.mz + best.n.z * 0.15, best.n, s );
		inLocal( () => ( kind === 'emidio' ? emidioFrontPiece : marcoFrontPiece )( framed( B, T ) ) );
		if ( towerOpt ) {

			// tower beside the front, set back, at whichever corner is clear of the neighbors (guessed)
			const hw = towerOpt.w / 2;
			const at = ( p, q ) => {

				const ux = ( q.x - p.x ) / best.len, uz = ( q.z - p.z ) / best.len;
				const x = p.x - best.n.x * ( hw + 0.2 ) - ux * ( hw + 0.4 ), z = p.z - best.n.z * ( hw + 0.2 ) - uz * ( hw + 0.4 );
				let hits = 0;
				for ( const [ dx, dz ] of [ [ 0, 0 ], [ 1, 1 ], [ 1, - 1 ], [ - 1, 1 ], [ - 1, - 1 ] ] ) if ( inBuilding( x + dx * hw * 0.9, z + dz * hw * 0.9 ) ) hits ++;
				return { x, z, hits };

			};

			const A = at( best.a, best.c ), Cc = at( best.c, best.a );
			const tp = A.hits < Cc.hits ? A : Cc;
			const TT = mul( placeAt( tp.x, Math.min( gy, heightAt( tp.x, tp.z ) ) - 0.5, tp.z, best.n, towerOpt.w / 5.5 ), M( - 11.35, 0, 16.85 ) );
			inLocal( () => tower( framed( B, TT ), towerOpt ) );
			best.tower = { x: tp.x, z: tp.z };

		}

		return best;

	};

	// Sant'Emidio opens on Largo Pietro Micca, east of the church (sources)
	const micca = plan.squares.find( ( q ) => /Pietro Micca/.test( q.name ) );
	const miccaC = micca ? micca.pts.reduce( ( m, p ) => ( { x: m.x + p.x / micca.pts.length, z: m.z + p.z / micca.pts.length } ), { x: 0, z: 0 } ) : { x: 295, z: - 73 };
	const emidioFront = pickFront( emidio, miccaC );
	const marcoFront = pickFront( marco );
	const fronts = new Set( [ emidioFront, marcoFront ].filter( Boolean ) );
	const isFrontEdge = ( a, c ) => [ ...fronts ].some( ( f ) => f.a === a && f.c === c );


	// the bell foundry's house: the front on Largo Barbieri of the block between Via F. Marinelli and
	// Corso Garibaldi, beside Sant'Amico (likely; the block and door are guessed)
	const FOUNDRY_HINT = { x: - 117, z: 234 };
	let works = null, worksEdge = null;
	{

		let bd = 6;
		for ( const b of buildings ) for ( let i = 0; i < b.pts.length; i ++ ) {

			const a = b.pts[ i ], c = b.pts[ ( i + 1 ) % b.pts.length ];
			const len = Math.hypot( c.x - a.x, c.z - a.z );
			const dd = Math.hypot( ( a.x + c.x ) / 2 - FOUNDRY_HINT.x, ( a.z + c.z ) / 2 - FOUNDRY_HINT.z );
			if ( len > 16 && dd < bd && ! b.tags.amenity ) {

				bd = dd; works = b; worksEdge = i;

			}

		}

	}

	let foundryOut = null;
	// the workshop floor, level with the ground at the middle of that front
	let worksFy = - Infinity;
	if ( works ) {

		const a = works.pts[ worksEdge ], c = works.pts[ ( worksEdge + 1 ) % works.pts.length ];
		const len = Math.hypot( c.x - a.x, c.z - a.z );
		const n = { x: ( c.z - a.z ) / len, z: - ( c.x - a.x ) / len };
		worksFy = heightAt( ( a.x + c.x ) / 2 + n.x * 0.8, ( a.z + c.z ) / 2 + n.z * 0.8 ) + 0.05;

	}

	let bi = 0;
	for ( const b of buildings ) {

		await step( 'Building the houses', 0.6 * ( bi ++ ) / buildings.length );
		const pts = b.pts;
		let perim = 0;
		for ( let i = 0; i < pts.length; i ++ ) perim += Math.hypot( pts[ ( i + 1 ) % pts.length ].x - pts[ i ].x, pts[ ( i + 1 ) % pts.length ].z - pts[ i ].z );
		let gMin = Infinity, gMax = - Infinity;
		for ( const p of pts ) {

			const h = heightAt( p.x, p.z );
			gMin = Math.min( gMin, h ); gMax = Math.max( gMax, h );

		}

		const isChurch = b.tags.amenity === 'place_of_worship' || /Chiesa|Maiella/.test( b.name );
		const isGate = !! b.tags.historic;
		const base = gMin - 2;
		const near = detailDist( b.box.x0 * 0.5 + b.box.x1 * 0.5, b.box.z0 * 0.5 + b.box.z1 * 0.5 ) < 90;
		const thick = ( 2 * b.area ) / perim; // about the half-width of the block
		if ( isChurch || isGate ) {

			// the church body stays below its front so the front reads against the sky
			const top = isChurch ? gMin + 12.5 : gMax + 7.5;
			for ( let i = 0; i < pts.length; i ++ ) {

				const a = pts[ i ], c = pts[ ( i + 1 ) % pts.length ];
				const len = Math.hypot( c.x - a.x, c.z - a.z );
				if ( len < 0.3 ) continue;
				const n = { x: ( c.z - a.z ) / len, z: - ( c.x - a.x ) / len };
				if ( inBuilding( ( a.x + c.x ) / 2 + n.x, ( a.z + c.z ) / 2 + n.z ) ) continue;
				// plain stone flank: no house windows on churches
				const s = new THREE.Shape(); rectPath( s, 0, base, len, top );
				const F = new THREE.Matrix4().makeBasis( new THREE.Vector3( ( c.x - a.x ) / len, 0, ( c.z - a.z ) / len ), new THREE.Vector3( 0, 1, 0 ), new THREE.Vector3( n.x, 0, n.z ) ).setPosition( a.x, 0, a.z );
				// behind a church front the flank wall steps back and the front stands before it
				const fe = isFrontEdge( a, c );
				B.add( extrude( s, 0.6, 2 ), 'castle', mul( F, M( 0, 0, fe ? - 1.4 : - 0.6 ) ), C( '#efe4d2' ) );

			}

			roof( B, pts, top, b.area, perim, 'roofB', C( '#f0d8c8' ) );
			continue;

		}

		// The block's low core: two floors over its lowest ground, roofed inside its outline. Every
		// frontage on it is cut into separate houses 5 to 9 m wide that rise from it on their own.
		// (on the founders' block, above the workshop's ceiling, which stands on the high side of a slope)
		const low = Math.max( gMin + 0.6 + 3.7 + 3.0, b === works ? worksFy + 4.2 : - Infinity );
		const D = clamp( thick * 0.9, 3, 8 );
		for ( let i = 0; i < pts.length; i ++ ) {

			const a = pts[ i ], c = pts[ ( i + 1 ) % pts.length ];
			const len = Math.hypot( c.x - a.x, c.z - a.z );
			if ( len < 0.3 ) continue;
			const n = { x: ( c.z - a.z ) / len, z: - ( c.x - a.x ) / len };
			// cut points: houses 5 to 9 m wide
			const cuts = [ 0 ];
			let prevFloors = 0;
			const isWorks = b === works && i === worksEdge;
			if ( isWorks ) cuts.push( len / 2 - 6, len / 2 + 6 );
			else {

				while ( len - cuts[ cuts.length - 1 ] > 14 ) cuts.push( cuts[ cuts.length - 1 ] + 5 + rng() * 4 );
				// the remainder (5 to 14 m) stays one house, or two halves when over 9 m
				const rem = len - cuts[ cuts.length - 1 ];
				if ( rem > 9 ) cuts.push( cuts[ cuts.length - 1 ] + rem / 2 );

			}

			cuts.push( len );
			for ( let k = 0; k < cuts.length - 1; k ++ ) {

				await step( 'Building the houses', 0.6 * bi / buildings.length );
				const t0 = cuts[ k ] / len, t1 = cuts[ k + 1 ] / len;
				const p0 = { x: lerp( a.x, c.x, t0 ), z: lerp( a.z, c.z, t0 ) };
				const p1 = { x: lerp( a.x, c.x, t1 ), z: lerp( a.z, c.z, t1 ) };
				const pmx = ( p0.x + p1.x ) / 2, pmz = ( p0.z + p1.z ) / 2;
				// a wall shared with the next outline is hidden: skip it
				if ( inBuilding( pmx + n.x * 1.0, pmz + n.z * 1.0 ) ) continue;
				const st = styleFor( rng );
				const founders = isWorks && k === 1;
				if ( founders ) Object.assign( st, { wall: 'plasterB', plaster: true, tint: C( '#eadfc8' ) } );
				// the ground at the foot of the front (a hand's width out), where its doors must meet it: read
				// farther out it is the street's height across a sloping lane, not the wall's
				const gfn = ( t ) => heightAt( lerp( p0.x, p1.x, t ) + n.x * 0.15, lerp( p0.z, p1.z, t ) + n.z * 0.15 );
				const gTop = Math.max( gfn( 0 ), gfn( 0.5 ), gfn( 1 ) );
				// 2 to 4 floors, varied, with b's mapped levels as a hint where OSM has them
				const tagged = Number( b.tags[ 'building:levels' ] );
				const r = rng();
				let floors = tagged ? clamp( tagged + ( r < 0.3 ? - 1 : r > 0.75 ? 1 : 0 ), 2, 5 ) : r < 0.25 ? 2 : r < 0.72 ? 3 : 4;
				// next-door houses differ by at most one floor, so the roofline steps rather than jumps
				if ( prevFloors ) floors = clamp( floors, prevFloors - 1, prevFloors + 1 );
				// the founders' house: tall, four floors, the family above the works
				if ( founders ) floors = 4;
				prevFloors = floors;
				const top = Math.max( low + 0.4, gTop + 0.6 + 3.7 + ( floors - 1 ) * st.FH + 0.3 );
				const dist = detailDist( pmx, pmz );
				const detail = founders || ( near && dist < 30 ) ? 2 : 1;
				let arch = null;
				if ( founders ) {

					const W = Math.hypot( p1.x - p0.x, p1.z - p0.z );
					foundryOut = foundry( B, { a: p0, R: { x: ( p1.x - p0.x ) / W, z: ( p1.z - p0.z ) / W }, n, W, fy: worksFy, top, inBuilding, heightAt } );
					arch = foundryOut.arch;

				}

				facade( B, p0, p1, n, base, top, gfn, st, rng, detail, dist < 9, arch );
				// the house stays inside its block: at a narrow point or a jog a full-depth house would push
				// its back wall and roof out over the next street, where they float above the far side
				let Dh = D;
				const inside = ( d ) => [ 0.15, 0.5, 0.85 ].every( ( s ) => inBuilding( lerp( p0.x, p1.x, s ) - n.x * d, lerp( p0.z, p1.z, s ) - n.z * d ) );
				while ( Dh > 2 && ! inside( Dh - 0.3 ) ) Dh -= 0.75;
				const chim = houseCap( B, p0, p1, n, low - 0.3, top, Dh, st, rng );
				if ( chim && dist < 120 ) SPOTS.chimney.push( { x: chim.x, y: chim.y, z: chim.z } );

			}

		}

		// the block's low core is closed by a flat fill under the house roofs: a sloped roof inset
		// from a concave outline throws thin spikes up past the lower houses
		{

			const contour = pts.map( ( p ) => new THREE.Vector2( p.x, - p.z ) );
			const tris = THREE.ShapeUtils.triangulateShape( contour, [] );
			const cp = [];
			for ( const [ i, j, k ] of tris ) for ( const v of [ i, j, k ] ) cp.push( pts[ v ].x, low + 0.1, pts[ v ].z );
			if ( cp.length ) {

				const cg = new THREE.BufferGeometry();
				cg.setAttribute( 'position', new THREE.Float32BufferAttribute( cp, 3 ) );
				cg.computeVertexNormals();
				B.add( cg, 'roofA', new THREE.Matrix4(), C( '#d8c4b0' ) );

			}

		}

	}

	await step( 'The church fronts', 0.6 );
	placeFront( emidioFront, 'emidio' );
	await step( 'The church fronts', 0.6 );
	placeFront( marcoFront, 'marco', { w: 6.4, onion: true } );
	// the founders' cart at their door
	if ( foundryOut ) cart( B, foundryOut.cart.x, foundryOut.cart.z, foundryOut.cart.ry );

	// ---- streets: sett paving ribbons over the plain ground ----
	let si = 0;
	for ( const s of streets ) {

		await step( 'Paving the streets', 0.6 + 0.1 * ( si ++ ) / streets.length );
		const pos = [];
		const P = s.pts;
		for ( let i = 0; i < P.length - 1; i ++ ) {

			await step( 'Paving the streets', 0.6 + 0.1 * si / streets.length );
			const a = P[ i ], b = P[ i + 1 ];
			const len = Math.hypot( b.x - a.x, b.z - a.z );
			if ( len < 0.05 ) continue;
			const nx = - ( b.z - a.z ) / len, nz = ( b.x - a.x ) / len;
			const n = Math.max( 1, Math.ceil( len / 2 ) );
			const w = s.hw + 0.6;
			for ( let k = 0; k < n; k ++ ) {

				const t0 = k / n, t1 = ( k + 1 ) / n;
				const x0 = lerp( a.x, b.x, t0 ), z0 = lerp( a.z, b.z, t0 ), x1 = lerp( a.x, b.x, t1 ), z1 = lerp( a.z, b.z, t1 );
				const q = ( x, z ) => [ x, heightAt( x, z ) + 0.04, z ];
				const A = q( x0 + nx * w, z0 + nz * w ), Bq = q( x0 - nx * w, z0 - nz * w ), Cq = q( x1 - nx * w, z1 - nz * w ), D = q( x1 + nx * w, z1 + nz * w );
				pos.push( ...A, ...D, ...Bq, ...Bq, ...D, ...Cq );

			}

			// round the joint so corners have no wedge gaps
			const disc = new THREE.CircleGeometry( w, 12 ).rotateX( - Math.PI / 2 );
			const dp = disc.attributes.position;
			for ( let k = 0; k < dp.count; k ++ ) dp.setY( k, heightAt( b.x + dp.getX( k ), b.z + dp.getZ( k ) ) + 0.04 );
			disc.computeVertexNormals();
			B.add( disc, s.type === 'steps' ? 'paving' : 'cobble', M( b.x, 0, b.z ) );

		}

		if ( ! pos.length ) continue;
		const g = new THREE.BufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
		g.computeVertexNormals();
		const nn = g.attributes.normal;
		for ( let i = 0; i < nn.count; i ++ ) if ( nn.getY( i ) < 0 ) nn.setXYZ( i, - nn.getX( i ), - nn.getY( i ), - nn.getZ( i ) );
		B.add( g, s.type === 'steps' ? 'paving' : 'cobble', new THREE.Matrix4() );

	}

	// ---- ground: a grid over the walked area, only near streets and buildings ----
	await step( 'Laying the ground', 0.7 );
	const CELL = 4;
	const near = new Set(), paved = new Set();
	const stamp = ( x, z, r, set = near ) => {

		for ( let i = Math.floor( ( x - r ) / CELL ); i <= Math.floor( ( x + r ) / CELL ); i ++ ) for ( let j = Math.floor( ( z - r ) / CELL ); j <= Math.floor( ( z + r ) / CELL ); j ++ ) set.add( i * 100003 + j );

	};

	for ( const s of streets ) for ( let i = 0; i < s.pts.length - 1; i ++ ) {

		const a = s.pts[ i ], b = s.pts[ i + 1 ];
		const n = Math.ceil( Math.hypot( b.x - a.x, b.z - a.z ) / 4 ) || 1;
		for ( let k = 0; k <= n; k ++ ) {

			stamp( lerp( a.x, b.x, k / n ), lerp( a.z, b.z, k / n ), 22 );
			// sett paving out to the house fronts, wider than the mapped street line
			if ( s.type !== 'track' && s.type !== 'path' ) stamp( lerp( a.x, b.x, k / n ), lerp( a.z, b.z, k / n ), s.hw + 4, paved );

		}

	}

	for ( const b of buildings ) stamp( ( b.box.x0 + b.box.x1 ) / 2, ( b.box.z0 + b.box.z1 ) / 2, Math.max( b.box.x1 - b.box.x0, b.box.z1 - b.box.z0 ) / 2 + 12 );
	// the open ground before each church front is paved
	for ( const f of [ emidioFront, marcoFront ] ) if ( f ) for ( let d = 0; d < 30; d += CELL ) for ( let w = - f.len / 2 - 2; w <= f.len / 2 + 2; w += CELL ) {

		const ux = ( f.c.x - f.a.x ) / f.len, uz = ( f.c.z - f.a.z ) / f.len;
		const x = f.mx + f.n.x * d + ux * w, z = f.mz + f.n.z * d + uz * w;
		if ( ! inBuilding( x, z ) ) {

			stamp( x, z, CELL, paved );
			stamp( x, z, CELL );

		}

	}

		// squares are paved wall to wall
	for ( const q of plan.squares ) {

		const bb = polyBounds( q.pts );
		for ( let x = bb.x0; x <= bb.x1 + CELL; x += CELL ) for ( let z = bb.z0; z <= bb.z1 + CELL; z += CELL ) {

			if ( pointInPoly( x, z, q.pts ) ) {

				stamp( x, z, CELL, paved );
				stamp( x, z, CELL );

			}

		}

	}
	const gTiles = new Map();
	for ( const k of near ) {

		await step( 'Laying the ground', 0.72 );
		const i = Math.round( k / 100003 ), j = k - i * 100003;
		const x0 = i * CELL, z0 = j * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
		const q = ( x, z ) => [ x, heightAt( x, z ), z ];
		const A = q( x0, z0 ), Bq = q( x1, z0 ), Cq = q( x1, z1 ), D = q( x0, z1 );
		const tk = Math.floor( x0 / 90 ) * 100003 + Math.floor( z0 / 90 );
		if ( ! gTiles.has( tk ) ) gTiles.set( tk, { gp: [], pp: [] } );
		const tl = gTiles.get( tk );
		( paved.has( k ) ? tl.pp : tl.gp ).push( ...A, ...D, ...Bq, ...Bq, ...D, ...Cq );

	}

	for ( const { gp, pp } of gTiles.values() ) {

		await step( 'Laying the ground', 0.76 );
		for ( const [ arr, key ] of [ [ pp, 'cobble' ], [ gp, 'dirt' ] ] ) {

			if ( ! arr.length ) continue;
			const g = new THREE.BufferGeometry();
			g.setAttribute( 'position', new THREE.Float32BufferAttribute( arr, 3 ) );
			g.computeVertexNormals();
			B.add( g, key, new THREE.Matrix4() );

		}

	}

	const onGround = ( x, z ) => near.has( Math.floor( x / CELL ) * 100003 + Math.floor( z / CELL ) );

	// ---- gaps along the walk filled with generated houses: "outline guessed" ----
	await step( 'Filling the gaps', 0.8 );
	const others = streets;
	const keepOpen = [ emidioFront, marcoFront ].filter( Boolean );
	const freeAt = ( x, z, self ) => {

		if ( inBuilding( x, z ) ) return false;
		for ( const f of keepOpen ) if ( Math.hypot( x - f.mx, z - f.mz ) < 16 ) return false;
		for ( const q of plan.squares ) if ( pointInPoly( x, z, q.pts ) ) return false;
		for ( const s of others ) if ( s !== self && polyDist( x, z, s.pts ) < s.hw + 1.2 ) return false;
		return true;

	};

	// only along the corso and its squares: down in the Ripa the open ground is real (Largo Barbieri
	// before the foundry, the front of Sant'Amico) and stays open
	for ( const s of route.filter( ( r ) => ! ripa( r ) ) ) {

		for ( let i = 0; i < s.pts.length - 1; i ++ ) {

			await step( 'Filling the gaps', 0.82 );
			const a = s.pts[ i ], b = s.pts[ i + 1 ];
			const len = Math.hypot( b.x - a.x, b.z - a.z );
			if ( len < 7 ) continue;
			const tx = ( b.x - a.x ) / len, tz = ( b.z - a.z ) / len;
			for ( const side of [ - 1, 1 ] ) {

				const nx = - tz * side, nz = tx * side; // from the street toward this side
				const off = s.hw + 0.4;
				let start = - 1;
				const flush = ( endT ) => {

					const W = endT - start;
					if ( W >= 6 ) {

						// facade line on this side, houses face the street (outward normal points back at it)
						let t0 = start + 0.5;
						const end = endT - 0.5;
						while ( end - t0 > 4.5 ) {

							let w = Math.min( end - t0, 6 + rng() * 3 );
							if ( end - t0 - w < 4.5 ) w = end - t0;
							// house() runs along R = runOf(N); for N = (-nx,-nz) that is (nz, -nx)
							const Rx = nz, Rz = - nx;
							const ax = a.x + tx * t0 + nx * off, az = a.z + tz * t0 + nz * off;
							const bx = a.x + tx * ( t0 + w ) + nx * off, bz = a.z + tz * ( t0 + w ) + nz * off;
							const forward = ( bx - ax ) * Rx + ( bz - az ) * Rz > 0;
							const o = forward ? { x: ax, z: az } : { x: bx, z: bz };
							const gfn = ( t ) => heightAt( o.x + Rx * w * t - nx * 0.6, o.z + Rz * w * t - nz * 0.6 );
							house( B, o, { x: - nx, z: - nz }, w, 9, { ...randomHouseStyle( rng ), rng, floors: 3 + ( rng() < 0.4 ? 1 : 0 ), gfn } );
							// footprint for walking: w along the street from o, 9 m deep away from it
							GUESSED_OUTLINES.push( { x: ( ax + bx ) / 2, z: ( az + bz ) / 2, w, o, R: { x: Rx, z: Rz }, n: { x: nx, z: nz }, d: 9 } );
							t0 += w;

						}

					}

					start = - 1;

				};

				for ( let t = 0; t <= len; t += 1 ) {

					const x = a.x + tx * t, z = a.z + tz * t;
					const free = freeAt( x + nx * ( off + 1.5 ), z + nz * ( off + 1.5 ), s ) && freeAt( x + nx * ( off + 7 ), z + nz * ( off + 7 ), s );
					if ( free && start < 0 ) start = t;
					if ( ! free && start >= 0 ) flush( t );

				}

				if ( start >= 0 ) flush( len );

			}

		}

	}

	// guessed houses count as buildings for walking
	const guessedBoxes = GUESSED_OUTLINES.slice();

	// ---- Porta Maggiore at Largo Sabelli: place from the sources, form guessed ----
	await step( 'The gate and the square', 0.85 );
	const sab = { x: 286, z: - 94 };
	const gateDir = { x: - 0.87, z: 0.49 }; // along the corso, toward the square
	{

		const s = route.find( ( r ) => /Vittorio/.test( r.name ) && r.pts.length > 10 );
		let dir = { x: - 0.87, z: 0.49 };
		if ( s ) {

			// direction of the corso at the junction
			let bi = 0, bd = Infinity;
			s.pts.forEach( ( p, i ) => {

				const d = Math.hypot( p.x - sab.x, p.z - sab.z );
				if ( d < bd ) {

					bd = d; bi = i;

				}

			} );
			const p = s.pts[ Math.max( 0, bi - 1 ) ], q = s.pts[ Math.min( s.pts.length - 1, bi + 1 ) ];
			const l = Math.hypot( q.x - p.x, q.z - p.z ) || 1;
			dir = { x: ( q.x - p.x ) / l, z: ( q.z - p.z ) / l };
			sab.x = s.pts[ bi ].x + dir.x * 14; sab.z = s.pts[ bi ].z + dir.z * 14;

		}

		gate( B, sab, dir, 6.4 );
		Object.assign( gateDir, dir );

	}

	// ---- the square in 1870: the grain-measuring stone, no fountain yet ----
	const sq = plan.squares.find( ( q ) => /Plebiscito/.test( q.name ) );
	const sqc = sq ? sq.pts.reduce( ( m, p ) => ( { x: m.x + p.x / sq.pts.length, z: m.z + p.z / sq.pts.length } ), { x: 0, z: 0 } ) : { x: 0, z: 0 };
	{

		// the grain-measuring stone on a stepped stone base, with the ground kept clear around it
		const y = heightAt( sqc.x, sqc.z );
		B.add( new THREE.CylinderGeometry( 2.2, 2.3, 0.5, 8 ), 'ashlar', M( sqc.x, y - 0.05, sqc.z, Math.PI / 8 ), C( '#e2d6c2' ) );
		B.add( new THREE.CylinderGeometry( 1.5, 1.55, 0.36, 8 ), 'ashlar', M( sqc.x, y + 0.38, sqc.z, Math.PI / 8 ), C( '#eadfcc' ) );
		B.add( new THREE.CylinderGeometry( 0.75, 0.85, 0.9, 16 ), 'ashlar', M( sqc.x, y + 1.01, sqc.z ), C( '#e8dcc6' ) );
		B.add( new THREE.CylinderGeometry( 0.5, 0.3, 0.06, 16 ), 'water', M( sqc.x, y + 1.44, sqc.z ), C( '#6a5a48' ) );
		OBSTACLES.push( { x: sqc.x, z: sqc.z, r: 2.4 } );

	}

	// life on the square: a bench, a cart, crates and barrels by the house fronts, pots at the doors
	if ( sq ) {

		const clear = ( x, z ) => Math.hypot( x - sqc.x, z - sqc.z ) > 5 && ! inBuilding( x, z );
		const P = sq.pts;
		let placed = 0;
		for ( let i = 0; i < P.length; i ++ ) {

			const a = P[ i ], c = P[ ( i + 1 ) % P.length ];
			const len = Math.hypot( c.x - a.x, c.z - a.z );
			if ( len < 3 ) continue;
			const tx = ( c.x - a.x ) / len, tz = ( c.z - a.z ) / len;
			for ( let s = 2; s < len - 2; s += 4 + rng() * 5 ) {

				// step in from the edge of the square toward its middle until clear of the houses
				const mx = a.x + tx * s, mz = a.z + tz * s;
				const ix = sqc.x - mx, iz = sqc.z - mz, il = Math.hypot( ix, iz ) || 1;
				let x = mx, z = mz, d = 0;
				while ( d < 6 && ( inBuilding( x, z ) || inBuilding( x - ( ix / il ) * 0.9, z - ( iz / il ) * 0.9 ) ) ) {

					d += 0.4; x = mx + ( ix / il ) * d; z = mz + ( iz / il ) * d;

				}

				if ( ! clear( x, z ) ) continue;
				const yy = heightAt( x, z ), face = Math.atan2( ix, iz );
				const k = placed ++ % 7;
				if ( k === 0 ) {

					woodBench( B, x + ( ix / il ) * 0.4, z + ( iz / il ) * 0.4, face );
					OBSTACLES.push( { x, z, r: 1.0 } );

				} else if ( k === 1 || k === 4 ) pot( B, x, yy, z, 1.1 + rng() * 0.2, rng() < 0.6 ? 'flowers' : 'leaves', rng() * 3 );
				else if ( k === 2 ) {

					crate( B, x, yy, z, 0.62, rng(), C( '#c2a57c' ) );
					crate( B, x + tx * 0.7, yy, z + tz * 0.7, 0.58, rng(), C( '#b39468' ) );
					OBSTACLES.push( { x, z, r: 1.0 } );

				} else if ( k === 3 ) barrel( B, x, z, yy );
				else if ( k === 5 && placed < 12 ) {

					cart( B, x + ( ix / il ) * 1.2, z + ( iz / il ) * 1.2, face + Math.PI / 2 );
					OBSTACLES.push( { x: x + ( ix / il ) * 1.2, z: z + ( iz / il ) * 1.2, r: 1.8 } );

				}

			}

		}

	}

	// laundry strung across some narrow lanes near the square
	{

		let lines = 0;
		for ( const s of streets ) {

			if ( lines >= 9 || s.hw > 2.7 || s.type === 'steps' ) continue;
			for ( let i = 0; i < s.pts.length - 1 && lines < 9; i ++ ) {

				const p = s.pts[ i ], q = s.pts[ i + 1 ];
				const mx = ( p.x + q.x ) / 2, mz = ( p.z + q.z ) / 2;
				if ( Math.hypot( mx, mz ) > 220 || rng() < 0.6 ) continue;
				const l = Math.hypot( q.x - p.x, q.z - p.z ) || 1;
				const nx = - ( q.z - p.z ) / l, nz = ( q.x - p.x ) / l;
				// reach out to the house walls on each side
				let wa = 0, wb = 0;
				while ( wa < 6 && ! inBuilding( mx + nx * wa, mz + nz * wa ) ) wa += 0.25;
				while ( wb < 6 && ! inBuilding( mx - nx * wb, mz - nz * wb ) ) wb += 0.25;
				if ( wa >= 6 || wb >= 6 || wa + wb < 2.5 || wa + wb > 8 ) continue;
				laundryLine( B, rng, { x: mx + nx * wa, z: mz + nz * wa }, { x: mx - nx * wb, z: mz - nz * wb }, Math.min( heightAt( mx + nx * wa, mz + nz * wa ), heightAt( mx - nx * wb, mz - nz * wb ) ) + 4.4 + rng() * 0.8 );
				lines ++;

			}

		}

	}

	// the coppersmiths' shops: copperware set out at the shop doors around the coppersmiths' stop
	// (the stop's place in poi.json is guessed, so is this display: basins and cauldrons stacked by
	// the door, pans hung over it). Placed from a hash of the door, so the town's other draws stay as
	// they were.
	const COPPER = { x: 62, z: - 18 };
	// a stack goes only where the street is at least 3 m across, so no lane is closed by it
	const roomy = ( x, z, nx, nz ) => {

		for ( let d = 0.3; d <= 3; d += 0.25 ) if ( inBuilding( x + nx * d, z + nz * d ) ) return false;
		return true;

	};
	for ( const sp of SHOPS ) if ( Math.hypot( sp.x - COPPER.x, sp.z - COPPER.z ) < 40 ) copperWare( B, sp, roomy );

	// a little life along the corso
	for ( const s of route ) for ( let i = 1; i < s.pts.length - 1; i += 2 ) {

		const p = s.pts[ i ], q = s.pts[ i + 1 ];
		const l = Math.hypot( q.x - p.x, q.z - p.z ) || 1;
		const nx = - ( q.z - p.z ) / l, nz = ( q.x - p.x ) / l;
		const side = rng() < 0.5 ? 1 : - 1;
		const x = p.x + nx * side * ( s.hw - 0.2 ), z = p.z + nz * side * ( s.hw - 0.2 );
		if ( inBuilding( x, z ) ) continue;
		const r = rng();
		if ( r < 0.35 ) barrel( B, x, z, heightAt( x, z ) );
		else if ( r < 0.6 ) pot( B, x, heightAt( x, z ), z, 1.0, rng() < 0.5 ? 'flowers' : 'leaves', rng() * 3 );
		else if ( r < 0.75 ) {

			crate( B, x, heightAt( x, z ), z, 0.6, rng(), C( '#b39468' ) );
			OBSTACLES.push( { x, z, r: 0.6 } );

		}

	}

	const group = await B.build( materials, ( f ) => step( 'Putting it together', 0.88 + 0.12 * f ) );

	return {
		group,
		heightAt,
		emidioFront, marcoFront, square: sqc, gate: sab, gateDir,
		foundryFront: foundryOut ? foundryOut.front : null,
		// inside the foundry's workshop the floor is level with its door
		groundY: ( x, z ) => ( foundryOut && foundryOut.room.has( x, z ) ? foundryOut.room.floor : heightAt( x, z ) ),
		walkable: ( x, z ) => {

			if ( foundryOut && foundryOut.room.has( x, z ) ) return foundryOut.room.open( x, z );
			if ( ! onGround( x, z ) ) return false;
			if ( inBuilding( x, z ) ) return false;
			for ( const g of guessedBoxes ) {

				const dx = x - g.o.x, dz = z - g.o.z;
				const u = dx * g.R.x + dz * g.R.z, v = dx * g.n.x + dz * g.n.z;
				if ( u > - 0.3 && u < g.w + 0.3 && v > - 0.3 && v < g.d ) return false;

			}
			for ( const o of OBSTACLES ) if ( ( x - o.x ) ** 2 + ( z - o.z ) ** 2 < o.r * o.r ) return false;
			return true;

		},
		routeDist,
		// draw distance: far tiles are lost in the haze anyway, and only near tiles cast shadows
		// far: cheaper stand-ins for the textured materials, used on wall tiles past FAR_MAT metres
		// returns true when anything that casts a shadow changed, so the shadow map needs redrawing
		cull( cam, far = null ) {

			let changed = false;
			for ( const tile of group.children ) {

				const c = tile.userData.c;
				if ( ! c ) continue;
				const d = Math.hypot( c.x - cam.x, c.z - cam.z );
				if ( far && tile.userData.lod === 'base' ) {

					const useFar = d > FAR_MAT;
					if ( tile.userData.far !== useFar ) {

						tile.userData.far = useFar;
						for ( const m of tile.children ) m.material = ( useFar && far[ m.name ] ) || materials[ m.name ];

					}

				}

				const detail = tile.userData.lod === 'detail';
				const vis = d < ( detail ? DRAW.detail : DRAW.base );
				if ( tile.visible !== vis ) {

					tile.visible = vis; changed = true;

				}

				const cast = d < ( detail ? DRAW.castDetail : DRAW.castBase );
				if ( tile.userData.cast !== cast ) {

					tile.userData.cast = cast; changed = true;
					tile.traverse( ( o ) => {

						if ( o.isMesh ) o.castShadow = cast && ! NO_SHADOW.has( o.name );

					} );

				}

			}

			return changed;

		},
		// a camera spot in front of a church: back out along its front until a wall or maxD
		viewOf( f, maxD = 24 ) {

			let d = 3;
			while ( d < maxD && ! inBuilding( f.mx + f.n.x * ( d + 1.5 ), f.mz + f.n.z * ( d + 1.5 ) ) ) d ++;
			return { x: f.mx + f.n.x * d, z: f.mz + f.n.z * d };

		},
	};

}

// A washing line between two house walls, with cloths pegged along it.
// copperware at a shop door: a basin with a cauldron on it each side of the door, a pan on the wall
const COPPER_TINT = C( '#ffc09a' );
const POT_SHAPE = [ [ 0, 0 ], [ 0.3, 0.01 ], [ 0.44, 0.1 ], [ 0.5, 0.32 ], [ 0.48, 0.58 ], [ 0.44, 0.68 ], [ 0.5, 0.71 ], [ 0.5, 0.74 ] ].map( ( [ x, y ] ) => new THREE.Vector2( x, y ) );
const BASIN_SHAPE = [ [ 0, 0 ], [ 0.42, 0.01 ], [ 0.5, 0.1 ], [ 0.54, 0.26 ], [ 0.58, 0.3 ] ].map( ( [ x, y ] ) => new THREE.Vector2( x, y ) );
function copperWare( B, sp, roomy ) {

	const hash = Math.abs( Math.sin( sp.x * 12.9898 + sp.z * 78.233 ) * 43758.5453 ) % 1;
	const F = M( sp.x, sp.y, sp.z, sp.yaw );
	const L = ( m ) => mul( F, m );
	for ( const sx of [ - 1, 1 ] ) {

		const x = sx * ( sp.w / 2 + 0.55 );
		const at = new THREE.Vector3( x, 0, 0 ).applyMatrix4( F );
		if ( ! roomy( at.x, at.z, Math.sin( sp.yaw ), Math.cos( sp.yaw ) ) ) continue;
		const b = 0.9 + 0.3 * ( ( hash * ( sx + 3 ) ) % 1 );
		B.add( new THREE.LatheGeometry( BASIN_SHAPE, 16 ).scale( b, b, b ), 'bronze', L( M( x, 0, 0.5 ) ), COPPER_TINT );
		const c = 0.55 + 0.2 * ( ( hash * ( sx + 5 ) ) % 1 );
		B.add( new THREE.LatheGeometry( POT_SHAPE, 16 ).scale( c, c, c ), 'bronze', L( M( x, 0.3 * b - 0.02, 0.5 ) ), COPPER_TINT );
		// a pan hung flat on the wall above the stack
		const r = 0.2 + 0.05 * ( ( hash * ( sx + 7 ) ) % 1 );
		B.add( new THREE.CylinderGeometry( r, r * 0.85, 0.05, 14 ).rotateX( Math.PI / 2 ), 'bronze', L( M( x, 1.18, 0.05 ) ), COPPER_TINT );
		// the stack stands in the street: walkers and the tour keep off it
		const o = new THREE.Vector3( x, 0, 0.5 ).applyMatrix4( F );
		OBSTACLES.push( { x: o.x, z: o.z, r: 0.1 + 0.6 * b } );

	}

}

function laundryLine( B, rng, a, b, y ) {

	const L = Math.hypot( b.x - a.x, b.z - a.z );
	const ry = Math.atan2( b.x - a.x, b.z - a.z );
	const sag = ( t ) => - 0.3 * 4 * t * ( 1 - t );
	const n = 10;
	for ( let i = 0; i < n; i ++ ) {

		const t0 = i / n, t1 = ( i + 1 ) / n;
		const x0 = lerp( a.x, b.x, t0 ), z0 = lerp( a.z, b.z, t0 ), x1 = lerp( a.x, b.x, t1 ), z1 = lerp( a.z, b.z, t1 );
		const y0 = y + sag( t0 ), y1 = y + sag( t1 );
		const l = Math.hypot( x1 - x0, y1 - y0, z1 - z0 );
		B.add( box( 0.014, 0.014, l ), 'cord', M( ( x0 + x1 ) / 2, ( y0 + y1 ) / 2, ( z0 + z1 ) / 2, ry, - Math.atan2( y1 - y0, Math.hypot( x1 - x0, z1 - z0 ) ) ) );

	}

	const cloths = [ '#f6f2ea', '#f4efe4', '#c8635a', '#5d82ad', '#e9c55e', '#9fb78c', '#f2e2c4', '#7b9ab8' ];
	let t = 0.12;
	while ( t < 0.88 ) {

		const w = 0.35 + rng() * 0.5, h = 0.45 + rng() * 0.55;
		const tm = t + w / ( 2 * L );
		const g = new THREE.PlaneGeometry( w, h, 3, 2 );
		const pa = g.attributes.position;
		for ( let i = 0; i < pa.count; i ++ ) pa.setZ( i, Math.sin( pa.getX( i ) * 5 + rng() ) * 0.03 );
		g.computeVertexNormals();
		B.add( g, 'cloth', M( lerp( a.x, b.x, tm ), y + sag( tm ) - h / 2, lerp( a.z, b.z, tm ), ry + Math.PI / 2 ), C( cloths[ Math.floor( rng() * cloths.length ) ] ) );
		t += w / L + 0.05 + rng() * 0.08;

	}

}

// ---------------------------------------------------------------------------------------------
// The two church fronts, each from the sources' few words and otherwise guessed. Local frame:
// outer face at z = 0 facing +z, centered on x = 0, ground at y = 0.
// ---------------------------------------------------------------------------------------------

// A pointed (Gothic) arch: jambs up to ys, then two arcs of radius equal to the span.
function pointedPath( p, x0, y0, x1, ys ) {

	const w = x1 - x0;
	p.moveTo( x0, y0 ); p.lineTo( x0, ys );
	p.absarc( x1, ys, w, Math.PI, Math.PI * 2 / 3, true );
	p.absarc( x0, ys, w, Math.PI / 3, 0, true );
	p.lineTo( x1, y0 ); p.lineTo( x0, y0 );
	return p;

}

function pointedBand( x0, x1, y0, ys, d ) {

	const s = pointedPath( new THREE.Shape(), x0 - d, y0, x1 + d, ys );
	s.holes.push( pointedPath( new THREE.Path(), x0, y0, x1, ys ) );
	return s;

}

function roundBand( cx, y0, ys, ri, ro ) {

	const s = new THREE.Shape();
	s.moveTo( cx - ro, y0 ); s.lineTo( cx - ro, ys ); s.absarc( cx, ys, ro, Math.PI, 0, true ); s.lineTo( cx + ro, y0 );
	s.lineTo( cx + ri, y0 ); s.lineTo( cx + ri, ys ); s.absarc( cx, ys, ri, 0, Math.PI, false ); s.lineTo( cx - ri, y0 );
	return s;

}

// Sant'Emidio: a flat-topped front with a crowning cornice, a white Gothic portal in receding
// orders, a large rose window, and a small statue of the saint in a niche at the top of the front.
function emidioFrontPiece( B ) {

	const W = 14, H = 17, T = 1.0;
	// warm local stone for the wall so the white portal, rose and statue stand out against it
	const wall = C( '#cdb898' ), white = C( '#fbf8f2' ), dark = C( '#1c1612' );
	const s = new THREE.Shape();
	rectPath( s, - W / 2, - 1.2, W / 2, H );
	s.holes.push( pointedPath( new THREE.Path(), - 1.3, 0.05, 1.3, 3.4 ) );
	const rose = new THREE.Path(); rose.absarc( 0, 11.2, 2.3, 0, Math.PI * 2, true ); s.holes.push( rose );
	const NY = 14.15; // the statue's niche, between the rose and the row of small arches
	s.holes.push( pointedPath( new THREE.Path(), - 0.5, NY, 0.5, NY + 1.6 ) );
	B.add( extrude( s, T, 32 ), 'ashlar', M( 0, 0, - T ), wall );
	// dark interior behind the openings, and the niche's back
	const back = new THREE.Shape(); rectPath( back, - W / 2 + 0.1, - 1.2, W / 2 - 0.1, H - 0.1 );
	B.add( new THREE.ShapeGeometry( back ), 'door', M( 0, 0, - T - 0.08 ), dark );
	B.add( new THREE.PlaneGeometry( 1.05, 2.2 ), 'ashlar', M( 0, NY + 0.9, - 0.45 ), C( '#d8cfc0' ) );
	// the portal: three receding white orders, a lintel and a carved lunette, wooden doors
	for ( let i = 0; i < 3; i ++ ) {

		const d = 0.22 + i * 0.26;
		B.add( extrude( pointedBand( - 1.3 - i * 0.26, 1.3 + i * 0.26, 0.05, 3.4, 0.26 ), 0.18 + ( 2 - i ) * 0.12, 16 ), 'ashlar', M( 0, 0, 0 ), white );
		B.add( box( 0.3, 3.4, 0.3 + ( 2 - i ) * 0.12 ), 'ashlar', M( - 1.3 - d, 1.72, 0.15 ), white );
		B.add( box( 0.3, 3.4, 0.3 + ( 2 - i ) * 0.12 ), 'ashlar', M( 1.3 + d, 1.72, 0.15 ), white );

	}

	B.add( box( 2.6, 0.3, 0.3 ), 'ashlar', M( 0, 3.25, - 0.2 ), white );
	B.add( new THREE.ShapeGeometry( pointedPath( new THREE.Shape(), - 1.3, 3.4, 1.3, 3.4 ), 12 ), 'ashlar', M( 0, 0, - 0.3 ), C( '#e6dccb' ) );
	// wooden doors, in a lighter wood tint (at #5a3d28 they showed as a black panel; in headless stills they
	// still read dark, so the cause may be elsewhere)
	B.add( new THREE.PlaneGeometry( 2.5, 3.2 ), 'door', M( 0, 1.65, - 0.35 ), C( '#9a7048' ) );
	// the rose: frame ring, twelve spokes, hub, glass behind
	const ring = new THREE.Shape(); ring.absarc( 0, 11.2, 2.75, 0, Math.PI * 2, false );
	const inner = new THREE.Path(); inner.absarc( 0, 11.2, 2.3, 0, Math.PI * 2, true ); ring.holes.push( inner );
	B.add( extrude( ring, 0.3, 48 ), 'ashlar', M( 0, 0, 0 ), white );
	for ( let i = 0; i < 12; i ++ ) B.add( box( 0.12, 2.2, 0.14 ), 'ashlar', M( Math.sin( i * Math.PI / 6 ) * 1.15, 11.2 + Math.cos( i * Math.PI / 6 ) * 1.15, - 0.3, 0, 0, - i * Math.PI / 6 ), white );
	B.add( new THREE.CylinderGeometry( 0.4, 0.4, 0.2, 16 ), 'ashlar', M( 0, 11.2, - 0.25, 0, Math.PI / 2 ), white );
	// the glass is dark and matte, as old leaded glass reads from the street by day: shiny glass mirrored
	// the pale sky and looked like a hole through the front
	B.add( new THREE.CircleGeometry( 2.3, 32 ), 'door', M( 0, 11.2, - 0.6 ), C( '#2e3238' ) );
	// the saint: a robed figure on a corbel in the niche (a generic figure; the real statue's form is not known here)
	B.add( box( 0.75, 0.2, 0.4 ), 'ashlar', M( 0, NY + 0.1, - 0.2 ), white );
	const robe = [ [ 0, 0 ], [ 0.34, 0 ], [ 0.3, 0.6 ], [ 0.24, 1.2 ], [ 0.27, 1.45 ], [ 0.16, 1.6 ], [ 0, 1.62 ] ].map( ( [ r, h ] ) => new THREE.Vector2( r, h ) );
	B.add( new THREE.LatheGeometry( robe, 14 ).scale( 0.72, 0.72, 0.72 ), 'ashlar', M( 0, NY + 0.2, - 0.25 ), white );
	B.add( new THREE.SphereGeometry( 0.11, 12, 8 ), 'ashlar', M( 0, NY + 0.2 + 1.17 + 0.1, - 0.25 ), white );
	B.add( box( 0.04, 0.65, 0.04 ), 'ashlar', M( 0.22, NY + 0.75, - 0.1, 0, 0, - 0.2 ), white ); // crozier
	// pilasters, string course, crowning cornice with a row of small arches
	for ( const px of [ - W / 2 + 0.3, W / 2 - 0.3 ] ) B.add( box( 0.6, H + 1.2, 0.3 ), 'ashlar', M( px, H / 2 - 0.6, 0.15 ), white );
	B.add( box( W, 0.25, 0.3 ), 'ashlar', M( 0, 7.9, 0.15 ), white );
	B.add( box( W + 0.4, 0.45, 0.6 ), 'ashlar', M( 0, H - 0.2, 0.2 ), white );
	for ( let x = - W / 2 + 0.9; x < W / 2 - 0.6; x += 0.75 ) B.add( extrude( roundBand( 0, 0, 0, 0.22, 0.3 ), 0.12, 6 ), 'ashlar', M( x, H - 0.85, 0 ), white );
	// three steps
	for ( let i = 1; i <= 3; i ++ ) B.add( box( 4.2 + i * 0.4, 0.16, 0.4 * i ), 'ashlar', M( 0, 0.16 * ( 3 - i ) + 0.08, 0.2 * i ), C( '#e2d6c2' ) );

}

// San Marco: a gabled front of rubble stone with white quoins, a round-arched white portal and a
// relief of San Marco's winged lion over it, and a small round window.
function marcoFrontPiece( B ) {

	const W = 13, H = 12, G = 4.5, T = 1.0;
	const white = C( '#f6f1e8' ), dark = C( '#1c1612' );
	const s = new THREE.Shape();
	s.moveTo( - W / 2, - 1.2 ); s.lineTo( W / 2, - 1.2 ); s.lineTo( W / 2, H ); s.lineTo( 0, H + G ); s.lineTo( - W / 2, H ); s.lineTo( - W / 2, - 1.2 );
	s.holes.push( archPath( new THREE.Path(), - 1.25, 0.05, 1.25, 3.0 ) );
	const ocu = new THREE.Path(); ocu.absarc( 0, 10.2, 0.9, 0, Math.PI * 2, true ); s.holes.push( ocu );
	B.add( extrude( s, T, 24 ), 'stoneB', M( 0, 0, - T ), C( '#efe6da' ) );
	const back = new THREE.Shape(); rectPath( back, - W / 2 + 0.1, - 1.2, W / 2 - 0.1, H );
	B.add( new THREE.ShapeGeometry( back ), 'door', M( 0, 0, - T - 0.08 ), dark );
	// quoins up both corners
	for ( const sx of [ - 1, 1 ] ) for ( let y = 0, k = 0; y < H; y += 0.55, k ++ ) B.add( box( k % 2 ? 0.7 : 1.1, 0.5, 0.12 ), 'ashlar', M( sx * ( W / 2 - ( k % 2 ? 0.35 : 0.55 ) ), y + 0.25, 0.05 ), white );
	// the portal: two round white orders, wooden doors
	for ( let i = 0; i < 2; i ++ ) B.add( extrude( roundBand( 0, 0.05, 3.0, 1.25 + i * 0.3, 1.55 + i * 0.3 ), 0.22 + ( 1 - i ) * 0.14, 20 ), 'ashlar', M( 0, 0, 0 ), white );
	B.add( new THREE.PlaneGeometry( 2.5, 4.3 ), 'door', M( 0, 2.2, - 0.4 ), C( '#5d4330' ) );
	// relief panel with the winged lion (a simple carved silhouette, guessed)
	B.add( box( 2.6, 1.5, 0.16 ), 'ashlar', M( 0, 5.6, 0.08 ), C( '#a89e90' ) );
	const lion = new THREE.Shape();
	[ [ - 0.95, - 0.5 ], [ - 0.6, - 0.5 ], [ - 0.55, - 0.15 ], [ 0.35, - 0.15 ], [ 0.45, - 0.5 ], [ 0.75, - 0.5 ], [ 0.7, 0.05 ], [ 0.95, 0.25 ], [ 0.9, 0.5 ], [ 0.65, 0.55 ], [ 0.45, 0.3 ], [ 0.1, 0.25 ],
		[ - 0.15, 0.6 ], [ - 0.55, 0.62 ], [ - 0.25, 0.3 ], [ - 0.7, 0.2 ], [ - 1.0, 0.45 ], [ - 0.9, 0.05 ] ].forEach( ( [ x, y ], i ) => ( i ? lion.lineTo( x, y ) : lion.moveTo( x, y ) ) );
	B.add( extrude( lion, 0.08, 2 ), 'ashlar', M( 0, 5.6, 0.16 ), C( '#fbf7f0' ) );
	// the round window's frame, the gable cornice and a cross
	const ring = new THREE.Shape(); ring.absarc( 0, 10.2, 1.2, 0, Math.PI * 2, false );
	const inn = new THREE.Path(); inn.absarc( 0, 10.2, 0.9, 0, Math.PI * 2, true ); ring.holes.push( inn );
	B.add( extrude( ring, 0.22, 32 ), 'ashlar', M( 0, 0, 0 ), white );
	B.add( new THREE.CircleGeometry( 0.9, 24 ), 'glass', M( 0, 10.2, - 0.6 ) );
	const slope = Math.atan2( G, W / 2 ), rl = Math.hypot( G, W / 2 ) + 0.4;
	for ( const sx of [ - 1, 1 ] ) B.add( box( rl, 0.35, 0.55 ), 'ashlar', M( sx * W / 4, H + G / 2 + 0.1, 0.2, 0, 0, - sx * slope ), white );
	B.add( box( W + 0.3, 0.3, 0.45 ), 'ashlar', M( 0, H - 0.05, 0.15 ), white );
	B.add( box( 0.1, 1.3, 0.1 ), 'iron', M( 0, H + G + 0.8, 0 ) );
	B.add( box( 0.6, 0.1, 0.1 ), 'iron', M( 0, H + G + 1.05, 0 ) );
	for ( let i = 1; i <= 2; i ++ ) B.add( box( 3.6 + i * 0.4, 0.16, 0.4 * i ), 'ashlar', M( 0, 0.16 * ( 2 - i ) + 0.08, 0.2 * i ), C( '#e2d6c2' ) );

}

// A town gate across the street: two round towers, an arched passage, a wall walk above.
function gate( B, c, dir, width ) {

	const n = { x: dir.z, z: - dir.x }; // across the street
	const gy = heightAt( c.x, c.z );
	const F = new THREE.Matrix4().makeBasis( new THREE.Vector3( n.x, 0, n.z ), new THREE.Vector3( 0, 1, 0 ), new THREE.Vector3( dir.x, 0, dir.z ) ).setPosition( c.x, gy, c.z );
	const L = ( m ) => mul( F, m );
	const tint = C( '#eadfcc' );
	const H = 9.5, D = 4.0, hw = width / 2;
	const s = new THREE.Shape();
	rectPath( s, - hw - 3, - 2, hw + 3, H );
	s.holes.push( archPath( new THREE.Path(), - 2.0, 0, 2.0, 3.6 ) );
	B.add( extrude( s, D, 24 ), 'castle', L( M( 0, 0, - D / 2 ) ), tint );
	B.add( extrude( archBandShape( 0, 3.6, 2.0, 2.5, 0 ), 0.12, 20 ), 'ashlar', L( M( 0, 0, D / 2 ) ), C( '#efe3cf' ) );
	B.add( extrude( archBandShape( 0, 3.6, 2.0, 2.5, 0 ), 0.12, 20 ), 'ashlar', L( M( 0, 0, - D / 2 - 0.12 ) ), C( '#efe3cf' ) );
	B.add( box( 2 * hw + 6.4, 0.3, D + 0.4 ), 'ashlar', L( M( 0, H + 0.15, 0 ) ), C( '#efe3cf' ) );
	for ( let x = - hw - 2.6; x <= hw + 2.7; x += 1.3 ) B.add( box( 0.7, 0.9, D * 0.25 ), 'castle', L( M( x, H + 0.75, D * 0.37 ) ), tint );
	for ( const sx of [ - 1, 1 ] ) {

		const tx = sx * ( hw + 3.4 );
		B.add( new THREE.CylinderGeometry( 2.6, 3.0, H + 4, 20 ), 'castle', L( M( tx, ( H + 4 ) / 2 - 2, 0 ) ), tint );
		B.add( new THREE.CylinderGeometry( 2.85, 2.85, 0.35, 20 ), 'ashlar', L( M( tx, H + 2.2, 0 ) ), C( '#efe3cf' ) );
		for ( let k = 0; k < 10; k ++ ) {

			const a = ( k / 10 ) * Math.PI * 2;
			B.add( box( 0.7, 0.9, 0.5 ), 'castle', L( M( tx + Math.cos( a ) * 2.55, H + 2.8, Math.sin( a ) * 2.55, - a ) ), tint );

		}

		B.add( new THREE.PlaneGeometry( 0.25, 1.1 ), 'glass', L( M( tx, 5.5, 2.96 ) ) );
		const p = new THREE.Vector3( tx, 0, 0 ).applyMatrix4( F );
		OBSTACLES.push( { x: p.x, z: p.z, r: 3.1 } );

	}

	for ( const sx of [ - 1, 1 ] ) {

		const p = new THREE.Vector3( sx * 3.35, 0, 0 ).applyMatrix4( F );
		OBSTACLES.push( { x: p.x, z: p.z, r: 1.3 } );

	}

	lantern( B, ...new THREE.Vector3( 2.6, 3.9, D / 2 ).applyMatrix4( F ).toArray(), Math.atan2( dir.x, dir.z ) );

}
