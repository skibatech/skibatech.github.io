// The town, generated in code: houses, church front and bell tower, fountain, paving, the lane and
// its details. The PLACES come from layout.js, which is guessed except where the research notes place things.
// The building TYPES (stone and plaster walls, terracotta roofs, shutters, iron balconies) are the
// generic 1800s central-Apennine hill-town vocabulary, not copies of any documented building.

import * as THREE from 'three';
import { Builder } from './builder.js';
import { mulberry32, smoothstep, lerp } from './util.js';
import {
	PIAZZA, FOUNTAIN, CHURCH, TOWER, STREET, STREET_W, SAMPLES,
	streetAt, streetY, groundY, OBSTACLES,
} from './layout.js';

const V = ( x, y, z ) => new THREE.Vector3( x, y, z );
const C = ( hex ) => new THREE.Color( hex );

function M( x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0 ) {

	return new THREE.Matrix4().compose(
		V( x, y, z ),
		new THREE.Quaternion().setFromEuler( new THREE.Euler( rx, ry, rz, 'YXZ' ) ),
		V( 1, 1, 1 ),
	);

}

const mul = ( a, b ) => new THREE.Matrix4().multiplyMatrices( a, b );

// Facade frame: local x runs along the facade (R), y is up, local +z is the outward normal (N).
function frameOf( ox, oz, R, N ) {

	const m = new THREE.Matrix4().makeBasis( V( R.x, 0, R.z ), V( 0, 1, 0 ), V( N.x, 0, N.z ) );
	m.setPosition( ox, 0, oz );
	return m;

}

// Given the outward normal, the facade's run direction that makes a proper rotation.
const runOf = ( N ) => ( { x: N.z, z: - N.x } );

const box = ( w, h, d ) => new THREE.BoxGeometry( w, h, d );

function extrude( shape, depth, curveSegments = 12 ) {

	return new THREE.ExtrudeGeometry( shape, { depth, bevelEnabled: false, curveSegments } );

}

function rectPath( p, x0, y0, x1, y1 ) {

	p.moveTo( x0, y0 ); p.lineTo( x1, y0 ); p.lineTo( x1, y1 ); p.lineTo( x0, y1 ); p.lineTo( x0, y0 );
	return p;

}

// Round-arched opening: straight jambs from y0 to the springing line ys, then a half circle.
function archPath( p, x0, y0, x1, ys ) {

	const cx = ( x0 + x1 ) / 2, r = ( x1 - x0 ) / 2;
	p.moveTo( x0, y0 ); p.lineTo( x1, y0 ); p.lineTo( x1, ys );
	p.absarc( cx, ys, r, 0, Math.PI, false );
	p.lineTo( x0, y0 );
	return p;

}

// An arch band (voussoir ring) as one closed outline, for portals and door surrounds.
function archBand( y0, ys, ri, ro, cx = 0 ) {

	const s = new THREE.Shape();
	s.moveTo( cx - ro, y0 ); s.lineTo( cx - ro, ys );
	s.absarc( cx, ys, ro, Math.PI, 0, true );
	s.lineTo( cx + ro, y0 ); s.lineTo( cx + ri, y0 ); s.lineTo( cx + ri, ys );
	s.absarc( cx, ys, ri, 0, Math.PI, false );
	s.lineTo( cx - ri, y0 );
	return s;

}

// Contact shading baked into vertex color: darker where walls meet the ground.
function groundAO( p ) {

	return lerp( 0.6, 1.0, smoothstep( 0.0, 1.6, p.y - groundY( p.x, p.z ) ) );

}

// lime-wash range, house to house: ochre, cream, faded rose, pale yellow, lime white, apricot, grey
// the two rose tints are dusty pinks: full rose read as hot and painted in the low sun
const PLASTER_TINTS = [ '#eab36a', '#f7edd6', '#ecc8b6', '#f3d993', '#f8f4ea', '#f0c38e', '#dcd7ce', '#e6c2ae' ];
const STONE_TINTS = [ '#ffffff', '#f4ece0', '#e4e2de', '#fff4e6' ];

// Spots the props pass fills later: balcony ends, door sides, window sills, chimney tops (world space).
export const SPOTS = { balcony: [], door: [], sill: [], chimney: [] };
const _sp = new THREE.Vector3();
function spot( list, F, x, y, z, extra = {} ) {

	_sp.set( x, y, z ).applyMatrix4( F );
	list.push( { x: _sp.x, y: _sp.y, z: _sp.z, ...extra } );

}
const SHUTTER_TINTS = [ '#5d7a56', '#5f8580', '#7a5a3e', '#82917a', '#7b4a3c', '#6a7d84', '#9a8a6a' ];
const FRAME_TINTS = [ '#e8e2d6', '#cfc6b4', '#8a7a62' ];
const DOOR_TINTS = [ '#d0a878', '#b08a64', '#b8b090', '#a08a70', '#d8bc8c', '#9aa88c' ];
const ROOF_TINTS = [ '#ffffff', '#f4e4d8', '#ffe8d8', '#e8d6cc' ];


// Soft dark band on the ground along a wall's foot (multiplied over the paving): contact shading.
function grime( B, o, R, N, W, gfn ) {

	const n = Math.max( 2, Math.ceil( W / 1.5 ) );
	const pos = [];
	const depth = 1.1;
	for ( let i = 0; i < n; i ++ ) {

		const t0 = i / n, t1 = ( i + 1 ) / n;
		const p = ( t, d ) => [ o.x + R.x * W * t + N.x * d, gfn( t ) + 0.014, o.z + R.z * W * t + N.z * d ];
		const a = p( t0, 0.02 ), b = p( t1, 0.02 ), c = p( t1, depth ), e = p( t0, depth );
		pos.push( ...a, ...b, ...c, ...a, ...c, ...e );

	}

	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
	g.setAttribute( 'normal', new THREE.Float32BufferAttribute( new Array( pos.length ).fill( 0 ).map( ( v, i ) => ( i % 3 === 1 ? 1 : 0 ) ), 3 ) );
	B.add( g, 'grime', new THREE.Matrix4(), new THREE.Color( 1, 1, 1 ), ( q ) => {

		const d = ( q.x - o.x ) * N.x + ( q.z - o.z ) * N.z;
		return lerp( 0.5, 1.0, smoothstep( 0.0, depth, d ) );

	} );

}

// ---------------------------------------------------------------------------------------------
// House: a facade with real openings (extruded, so windows have depth), a body behind it,
// a roof, and the small things that make it read as lived in.
// ---------------------------------------------------------------------------------------------

function house( B, o, N, W, D, opt ) {

	const rng = opt.rng;
	const pick = ( arr ) => arr[ Math.floor( rng() * arr.length ) ];
	const R = runOf( N );
	const F = frameOf( o.x, o.z, R, N );
	const T = 0.45;
	const gfn = opt.gfn;
	const g0 = gfn( 0 ), g1 = gfn( 1 ), gc = gfn( 0.5 );
	const gAt = ( x ) => gfn( THREE.MathUtils.clamp( x / W, 0, 1 ) );
	const yb = Math.min( g0, g1 ) - 1.4;
	const floors = opt.floors;
	const FH = opt.floorH ?? 3.25;
	const GH = FH + 0.45;
	const level = ( k ) => gc + ( k === 0 ? 0 : GH + ( k - 1 ) * FH );
	const yt = level( floors ) + 0.25;
	const plaster = opt.wall.startsWith( 'plaster' );
	const pitch = 0.4;
	const gable = !! opt.gableFront;
	const gableH = gable ? ( W / 2 + 0.3 ) * Math.tan( pitch ) : 0;
	const wallTint = opt.tint;
	const stoneTrim = C( '#e6dccb' );
	const shutterTint = C( pick( SHUTTER_TINTS ) );
	const frameTint = C( pick( FRAME_TINTS ) );
	const doorTint = C( pick( DOOR_TINTS ) );
	const L = ( m ) => mul( F, m );

	// ---- openings ----
	const nb = Math.max( 1, Math.floor( ( W - 0.9 ) / 2.45 ) );
	const bayW = W / nb;
	const cx = ( k ) => bayW * ( k + 0.5 );
	const doorBay = nb === 1 ? 0 : ( opt.doorBay ?? Math.floor( rng() * nb ) );
	const open = [];
	for ( let k = 0; k < nb; k ++ ) {

		const x = cx( k );
		if ( k === doorBay ) {

			const w = rng() < 0.4 ? 1.5 : 1.2;
			const y0 = Math.max( gAt( x - w / 2 ), gAt( x + w / 2 ) ) + 0.14;
			open.push( { kind: 'door', x0: x - w / 2, x1: x + w / 2, y0, y1: y0 + 2.4, arch: rng() < 0.6 } );

		} else {

			const r = rng();
			if ( r < 0.32 && bayW > 2.2 && ! opt.noShops ) {

				const w = 1.7;
				const y0 = Math.max( gAt( x - w / 2 ), gAt( x + w / 2 ) ) + 0.14;
				open.push( { kind: 'door', x0: x - w / 2, x1: x + w / 2, y0, y1: y0 + 2.55, arch: true, shop: true } );

			} else if ( r < 0.85 ) {

				const w = 0.8;
				const y0 = Math.max( gAt( x - w / 2 ), gAt( x + w / 2 ) ) + 1.35;
				open.push( { kind: 'grille', x0: x - w / 2, x1: x + w / 2, y0, y1: y0 + 0.95 } );

			}

		}

	}

	const balconyBay = nb >= 2 && rng() < 0.65 ? doorBay : - 1;
	for ( let f = 1; f < floors; f ++ ) {

		const top = f === floors - 1;
		for ( let k = 0; k < nb; k ++ ) {

			const x = cx( k );
			if ( rng() < 0.06 ) continue; // a walled-up window, common enough in old towns
			if ( f === 1 && k === balconyBay ) {

				const w = 1.15;
				open.push( { kind: 'balcony', x0: x - w / 2, x1: x + w / 2, y0: level( f ) + 0.05, y1: level( f ) + 2.45, floor: f } );
				continue;

			}

			const w = top && rng() < 0.4 ? 0.85 : 1.0;
			const h = top ? 1.4 : 1.65;
			const y0 = level( f ) + 0.85;
			open.push( { kind: 'window', x0: x - w / 2, x1: x + w / 2, y0, y1: y0 + h } );

		}

	}

	// ---- facade wall with holes ----
	const shape = new THREE.Shape();
	shape.moveTo( 0, yb ); shape.lineTo( W, yb ); shape.lineTo( W, yt );
	if ( gable ) shape.lineTo( W / 2, yt + gableH );
	shape.lineTo( 0, yt ); shape.lineTo( 0, yb );
	for ( const op of open ) {

		const p = new THREE.Path();
		if ( op.arch ) archPath( p, op.x0, op.y0, op.x1, op.y1 - ( op.x1 - op.x0 ) / 2 );
		else rectPath( p, op.x0, op.y0, op.x1, op.y1 );
		shape.holes.push( p );

	}

	const facadeAO = ( p ) => {

		const z = ( p.x - o.x ) * N.x + ( p.z - o.z ) * N.z;
		return lerp( 0.5, 1.0, smoothstep( - T, - 0.03, z ) ) * groundAO( p );

	};

	B.add( extrude( shape, T ), opt.wall, L( M( 0, 0, - T ) ), wallTint, facadeAO );

	// ---- body behind the facade ----
	B.add( box( W - 0.04, yt - yb, D - T ), opt.wall, L( M( W / 2, ( yt + yb ) / 2, - T - ( D - T ) / 2 ) ), wallTint, groundAO );

	// ---- trims ----
	const trimKey = 'ashlar';
	if ( plaster ) {

		// stone plinth, broken by low openings
		const pTop = Math.max( g0, g1 ) + 0.75;
		const cuts = open.filter( ( op ) => op.y0 < pTop ).map( ( op ) => [ op.x0 - 0.02, op.x1 + 0.02 ] ).sort( ( a, b ) => a[ 0 ] - b[ 0 ] );
		let x = 0;
		for ( const [ a, b ] of [ ...cuts, [ W, W ] ] ) {

			if ( a - x > 0.05 ) B.add( box( a - x, pTop - yb, 0.07 ), 'stoneB', L( M( ( x + a ) / 2, ( pTop + yb ) / 2, 0.02 ) ), stoneTrim, groundAO );
			x = Math.max( x, b );

		}

		// corner quoins
		for ( let y = pTop, i = 0; y < yt - 0.3; y += 0.36, i ++ ) {

			const w = i % 2 ? 0.34 : 0.56;
			for ( const ex of [ w / 2, W - w / 2 ] ) {

				B.add( box( w, 0.33, 0.06 ), trimKey, L( M( ex, y + 0.17, 0.025 ) ), stoneTrim, groundAO );

			}

		}

		// string course above the ground floor
		B.add( box( W, 0.14, 0.09 ), trimKey, L( M( W / 2, level( 1 ) - 0.12, 0.04 ) ), stoneTrim );

	}

	// eave cornice
	if ( ! gable ) {

		const ck = plaster ? trimKey : opt.wall;
		B.add( box( W + 0.06, 0.24, 0.3 ), ck, L( M( W / 2, yt - 0.12, 0.1 ) ), plaster ? stoneTrim : wallTint );
		B.add( box( W + 0.14, 0.1, 0.44 ), ck, L( M( W / 2, yt + 0.03, 0.17 ) ), plaster ? stoneTrim : wallTint );

	}

	// ---- per-opening details ----
	for ( const op of open ) {

		const w = op.x1 - op.x0, h = op.y1 - op.y0, mx = ( op.x0 + op.x1 ) / 2;
		if ( op.kind === 'door' ) {

			const leaf = new THREE.Shape();
			if ( op.arch ) archPath( leaf, op.x0, op.y0, op.x1, op.y1 - w / 2 );
			else rectPath( leaf, op.x0, op.y0, op.x1, op.y1 );
			B.add( new THREE.ShapeGeometry( leaf, 12 ), 'door', L( M( 0, 0, - 0.3 ) ), doorTint, ( p ) => 0.9 * groundAO( p ) );
			// threshold step
			const gLow = Math.min( gAt( op.x0 ), gAt( op.x1 ) );
			B.add( box( w + 0.3, op.y0 - gLow + 0.3, 0.5 ), trimKey, L( M( mx, ( op.y0 + gLow - 0.3 ) / 2, 0.1 ) ), stoneTrim, groundAO );
			for ( const ex of [ op.x0 - 0.5, op.x1 + 0.5 ] ) if ( ex > 0.4 && ex < W - 0.4 ) spot( SPOTS.door, F, ex, gAt( ex ), 0.32 );
			// surround
			if ( op.arch ) {

				B.add( extrude( archBand( op.y0, op.y1 - w / 2, w / 2, w / 2 + 0.22, mx ), 0.07 ), trimKey, L( M( 0, 0, - 0.01 ) ), stoneTrim, groundAO );

			} else {

				B.add( box( w + 0.5, 0.28, 0.08 ), trimKey, L( M( mx, op.y1 + 0.14, 0.03 ) ), stoneTrim );
				for ( const ex of [ op.x0 - 0.1, op.x1 + 0.1 ] ) B.add( box( 0.2, h, 0.07 ), trimKey, L( M( ex, op.y0 + h / 2, 0.025 ) ), stoneTrim, groundAO );

			}

			continue;

		}

		if ( op.kind === 'grille' ) {

			B.add( new THREE.PlaneGeometry( w, h ), 'glass', L( M( mx, op.y0 + h / 2, - 0.3 ) ) );
			for ( let i = 1; i <= 4; i ++ ) B.add( box( 0.024, h, 0.024 ), 'iron', L( M( op.x0 + ( w * i ) / 5, op.y0 + h / 2, - 0.1 ) ) );
			for ( const yy of [ op.y0 + 0.2, op.y1 - 0.2 ] ) B.add( box( w, 0.024, 0.024 ), 'iron', L( M( mx, yy, - 0.1 ) ) );
			B.add( box( w + 0.2, 0.08, 0.24 ), trimKey, L( M( mx, op.y0 - 0.04, 0.05 ) ), stoneTrim );
			continue;

		}

		// window or balcony door: glass, frame, sill, surround, shutters
		const zg = - 0.24;
		B.add( new THREE.PlaneGeometry( w, h ), 'glass', L( M( mx, op.y0 + h / 2, zg ) ) );
		const ft = 0.06;
		B.add( box( w, ft, 0.07 ), 'wood', L( M( mx, op.y1 - ft / 2, zg ) ), frameTint );
		B.add( box( w, ft, 0.07 ), 'wood', L( M( mx, op.y0 + ft / 2, zg ) ), frameTint );
		B.add( box( ft, h, 0.07 ), 'wood', L( M( op.x0 + ft / 2, op.y0 + h / 2, zg ) ), frameTint );
		B.add( box( ft, h, 0.07 ), 'wood', L( M( op.x1 - ft / 2, op.y0 + h / 2, zg ) ), frameTint );
		B.add( box( 0.045, h, 0.06 ), 'wood', L( M( mx, op.y0 + h / 2, zg ) ), frameTint );
		B.add( box( w, 0.045, 0.06 ), 'wood', L( M( mx, op.y0 + h * 0.68, zg ) ), frameTint );
		if ( op.kind === 'window' ) {

			B.add( box( w + 0.22, 0.08, 0.26 ), trimKey, L( M( mx, op.y0 - 0.04, 0.06 ) ), stoneTrim );
			spot( SPOTS.sill, F, mx + ( rng() - 0.5 ) * w * 0.5, op.y0, 0.1 );

		}
		if ( plaster ) {

			B.add( box( w + 0.34, 0.2, 0.06 ), trimKey, L( M( mx, op.y1 + 0.1, 0.025 ) ), stoneTrim );
			for ( const ex of [ op.x0 - 0.08, op.x1 + 0.08 ] ) B.add( box( 0.16, h, 0.05 ), trimKey, L( M( ex, op.y0 + h / 2, 0.02 ) ), stoneTrim );

		} else {

			B.add( box( w + 0.3, 0.22, 0.05 ), trimKey, L( M( mx, op.y1 + 0.11, 0.02 ) ), stoneTrim );

		}

		// shutters (persiane): open flat, ajar, or closed
		if ( rng() < 0.88 ) {

			const r = rng();
			const closed = r < 0.28;
			const theta = closed ? 0 : r < 0.75 ? Math.PI - 0.06 : 1.25 + rng() * 0.7;
			const zs = closed ? - 0.08 : 0.1;
			const lw = w / 2 - 0.005;
			const leaf = box( lw, h - 0.02, 0.035 ).translate( lw / 2, ( h - 0.02 ) / 2, 0 );
			const rails = [];
			for ( let yy = 0.12; yy < h - 0.05; yy += 0.11 ) rails.push( box( lw - 0.06, 0.018, 0.05 ).translate( lw / 2, yy, 0.0 ) );
			const sMat = ( hx, ry ) => L( mul( M( hx, op.y0 + 0.01, zs ), M( 0, 0, 0, ry ) ) );
			const left = sMat( op.x0, - theta ), right = sMat( op.x1, Math.PI + theta );
			B.add( leaf, 'wood', left, shutterTint );
			B.add( leaf, 'wood', right, shutterTint );
			for ( const rg of rails ) {

				B.add( rg, 'wood', left, shutterTint, () => 0.8 );
				B.add( rg, 'wood', right, shutterTint, () => 0.8 );

			}

		}

		if ( op.kind === 'balcony' ) {

			const bw = w + 0.8, bd = 0.62, y = op.y0 - 0.05;
			B.add( box( bw, 0.1, bd ), trimKey, L( M( mx, y - 0.05, bd / 2 ) ), stoneTrim );
			for ( const ex of [ mx - bw / 2 + 0.12, mx + bw / 2 - 0.12 ] ) {

				B.add( box( 0.12, 0.3, 0.46 ).translate( 0, - 0.15, 0.23 ), trimKey, L( M( ex, y - 0.1, 0 ) ), stoneTrim );

			}

			spot( SPOTS.balcony, F, mx - bw / 2 + 0.28, y, bd * 0.5 );
			spot( SPOTS.balcony, F, mx + bw / 2 - 0.28, y, bd * 0.5 );
			const rh = 0.98;
			B.add( box( bw, 0.03, 0.035 ), 'iron', L( M( mx, y + rh, bd - 0.03 ) ) );
			B.add( box( bw, 0.02, 0.02 ), 'iron', L( M( mx, y + 0.1, bd - 0.03 ) ) );
			for ( const sx of [ - 1, 1 ] ) {

				B.add( box( 0.035, 0.03, bd ), 'iron', L( M( mx + sx * ( bw / 2 - 0.02 ), y + rh, bd / 2 ) ) );
				B.add( box( 0.02, 0.02, bd ), 'iron', L( M( mx + sx * ( bw / 2 - 0.02 ), y + 0.1, bd / 2 ) ) );

			}

			for ( let x = mx - bw / 2 + 0.03; x <= mx + bw / 2 - 0.02; x += 0.11 ) B.add( box( 0.012, rh, 0.012 ), 'iron', L( M( x, y + rh / 2, bd - 0.03 ) ) );
			for ( const sx of [ - 1, 1 ] ) {

				for ( let z = 0.1; z < bd - 0.05; z += 0.11 ) B.add( box( 0.012, rh, 0.012 ), 'iron', L( M( mx + sx * ( bw / 2 - 0.02 ), y + rh / 2, z ) ) );

			}

			// a ring of scrollwork on the front, plain iron circles
			for ( let x = mx - bw / 2 + 0.3; x < mx + bw / 2 - 0.2; x += 0.42 ) {

				B.add( new THREE.TorusGeometry( 0.1, 0.007, 4, 14 ), 'iron', L( M( x, y + rh - 0.17, bd - 0.03 ) ) );

			}

		}

	}

	// ---- roof ----
	const roofKey = opt.roof;
	const roofTint = C( pick( ROOF_TINTS ) );
	const ov = 0.45;
	const th = 0.09;
	if ( ! gable ) {

		const half = D / 2;
		const yr = yt + half * Math.tan( pitch );
		const len = ( half + ov ) / Math.cos( pitch );
		const drop = ( half + ov ) * Math.tan( pitch );
		B.add( box( W + 0.5, th, len ), roofKey, L( M( W / 2, yr - drop / 2 + th, - half + ( half + ov ) / 2, 0, pitch ) ), roofTint );
		B.add( box( W + 0.5, th, len ), roofKey, L( M( W / 2, yr - drop / 2 + th, - half - ( half + ov ) / 2, 0, - pitch ) ), roofTint );
		B.add( box( W + 0.55, 0.16, 0.3 ), roofKey, L( M( W / 2, yr + th + 0.04, - half, 0, Math.PI / 4 ) ), roofTint );
		const tri = new THREE.Shape();
		tri.moveTo( 0, yt ); tri.lineTo( D, yt ); tri.lineTo( D / 2, yr ); tri.lineTo( 0, yt );
		for ( const ex of [ 0.02, W - T - 0.02 ] ) {

			B.add( extrude( tri, T ), opt.wall, L( mul( M( ex, 0, 0 ), M( 0, 0, 0, Math.PI / 2 ) ) ), wallTint );

		}

		if ( rng() < 0.7 ) {

			const chx = W * ( 0.2 + rng() * 0.6 ), chz = - half - 1.3;
			const base = yr - 1.3 * Math.tan( pitch );
			B.add( box( 0.6, 1.9, 0.6 ), plaster ? opt.wall : 'stoneB', L( M( chx, base + 0.75, chz ) ), wallTint );
			B.add( box( 0.82, 0.08, 0.82 ), 'ashlar', L( M( chx, base + 1.74, chz ) ), stoneTrim );
			B.add( box( 0.5, 0.14, 0.5 ), roofKey, L( M( chx, base + 1.86, chz ) ), roofTint );
			spot( SPOTS.chimney, F, chx, base + 1.95, chz );

		}

	} else {

		const half = W / 2 + 0.3;
		const yr = yt + gableH;
		const len = half / Math.cos( pitch );
		B.add( box( len, th, D + 2 * ov ), roofKey, L( M( W / 2 - half / 2, yr - gableH / 2 + th, - D / 2, 0, 0, pitch ) ), roofTint );
		B.add( box( len, th, D + 2 * ov ), roofKey, L( M( W / 2 + half / 2, yr - gableH / 2 + th, - D / 2, 0, 0, - pitch ) ), roofTint );
		B.add( box( 0.3, 0.16, D + 2 * ov + 0.05 ), roofKey, L( M( W / 2, yr + th + 0.04, - D / 2, 0, 0, Math.PI / 4 ) ), roofTint );
		const tri = new THREE.Shape();
		tri.moveTo( 0, yt ); tri.lineTo( W, yt ); tri.lineTo( W / 2, yt + gableH ); tri.lineTo( 0, yt );
		B.add( extrude( tri, T ), opt.wall, L( M( 0, 0, - D ) ), wallTint );
		// raking cornices on the street gable
		const rl = Math.hypot( W / 2, gableH ) + 0.3;
		const ra = Math.atan2( gableH, W / 2 );
		const ck = plaster ? trimKey : opt.wall;
		B.add( box( rl, 0.18, 0.32 ), ck, L( M( W / 4, yt + gableH / 2, 0.1, 0, 0, ra ) ), plaster ? stoneTrim : wallTint );
		B.add( box( rl, 0.18, 0.32 ), ck, L( M( ( 3 * W ) / 4, yt + gableH / 2, 0.1, 0, 0, - ra ) ), plaster ? stoneTrim : wallTint );
		// a small round attic vent in the gable
		B.add( new THREE.CircleGeometry( 0.22, 16 ), 'glass', L( M( W / 2, yt + gableH * 0.45, 0.01 ) ) );
		B.add( new THREE.TorusGeometry( 0.25, 0.06, 6, 20 ), trimKey, L( M( W / 2, yt + gableH * 0.45, 0.03 ) ), stoneTrim );

	}

	grime( B, o, R, N, W, gfn );
	return { yt };

}

function randomHouseStyle( rng ) {

	const plaster = rng() < 0.65;
	return {
		wall: plaster ? ( rng() < 0.82 ? 'plasterA' : 'plasterB' ) : ( rng() < 0.5 ? 'stoneA' : 'stoneB' ),
		tint: C( plaster ? PLASTER_TINTS[ Math.floor( rng() * PLASTER_TINTS.length ) ] : STONE_TINTS[ Math.floor( rng() * STONE_TINTS.length ) ] ),
		roof: rng() < 0.5 ? 'roofA' : 'roofB',
	};

}

// A straight row of houses along a facade line, with gaps (alleys, the lane) left open.
function row( B, rng, o, N, length, gaps, opt = {} ) {

	const R = runOf( N );
	let a = 0;
	const segs = [];
	const sorted = [ ...gaps ].sort( ( p, q ) => p[ 0 ] - q[ 0 ] );
	for ( const [ g0, g1 ] of [ ...sorted, [ length, length ] ] ) {

		if ( g0 - a > 0.5 ) segs.push( [ a, g0 ] );
		a = g1;

	}

	for ( const [ s0, s1 ] of segs ) {

		let x = s0;
		while ( s1 - x > 0.5 ) {

			let w = 5.6 + rng() * 3.4;
			if ( s1 - x - w < 4.5 ) w = s1 - x;
			const st = randomHouseStyle( rng );
			house( B, { x: o.x + R.x * x, z: o.z + R.z * x }, N, w, opt.depth ?? 10, {
				...st, rng, floors: opt.floors ? opt.floors( rng ) : 3 + ( rng() < 0.5 ? 1 : 0 ),
				gfn: () => 0, gableFront: rng() < ( opt.gableP ?? 0.12 ),
			} );
			x += w;

		}

	}

	// a recessed back wall in each alley gap, so the gap reads as a lane going on
	for ( const [ g0, g1 ] of sorted ) {

		if ( opt.noAlleyWalls ) continue;
		const st = randomHouseStyle( rng );
		house( B, { x: o.x + R.x * ( g0 - 0.6 ) - N.x * 7, z: o.z + R.z * ( g0 - 0.6 ) - N.z * 7 }, N, g1 - g0 + 1.2, 6, {
			...st, rng, floors: 3, gfn: () => 0, noShops: true,
		} );

	}

}

// ---------------------------------------------------------------------------------------------
// Church front and bell tower (guessed placement; generic Romanesque-style vocabulary).
// ---------------------------------------------------------------------------------------------

function church( B, opt = {} ) {

	const z = CHURCH.z, T = 1.0;
	const tint = C( '#f3e4c8' );
	const trim = C( '#efe0c4' );
	const F = M( 0, 0, z );
	const L = ( m ) => mul( F, m );
	const yb = - 1, d0 = 0.48;
	const s = new THREE.Shape();
	s.moveTo( - 8, yb ); s.lineTo( 8, yb ); s.lineTo( 8, 11 ); s.lineTo( 4.5, 12.6 ); s.lineTo( 4.5, 18 );
	s.lineTo( 0, 21 ); s.lineTo( - 4.5, 18 ); s.lineTo( - 4.5, 12.6 ); s.lineTo( - 8, 11 ); s.lineTo( - 8, yb );
	// main portal, rose window, side portals and their small windows
	s.holes.push( archPath( new THREE.Path(), - 1.35, d0, 1.35, 3.8 ) );
	const hasRose = opt.rose !== false;
	if ( hasRose ) {

		const rose = new THREE.Path(); rose.absarc( 0, 12.2, 1.8, 0, Math.PI * 2, true ); s.holes.push( rose );

	}
	for ( const sx of [ - 1, 1 ] ) {

		s.holes.push( archPath( new THREE.Path(), sx * 6.1 - 0.85, d0, sx * 6.1 + 0.85, 2.9 ) );
		s.holes.push( archPath( new THREE.Path(), sx * 6.1 - 0.32, 6.4, sx * 6.1 + 0.32, 8.2 ) );

	}

	const ao = ( p ) => lerp( 0.5, 1, smoothstep( z - T, z - 0.05, p.z ) ) * groundAO( p );
	B.add( extrude( s, T, 32 ), 'ashlar', L( M( 0, 0, - T ) ), tint, ao );

	// stepped portal: three arch rings standing proud of the wall
	for ( let i = 0; i < 3; i ++ ) {

		const ri = 1.35 + i * 0.24, ro = ri + 0.24;
		B.add( extrude( archBand( d0, 3.8, ri, ro ), 0.12 + ( 2 - i ) * 0.1, 24 ), 'ashlar', L( M( 0, 0, 0 ) ), trim, groundAO );

	}

	const portalLeaf = archPath( new THREE.Shape(), - 1.35, d0, 1.35, 3.8 );
	B.add( new THREE.ShapeGeometry( portalLeaf, 20 ), 'door', L( M( 0, 0, - 0.85 ) ), C( '#7a5a40' ), () => 0.7 );
	for ( const sx of [ - 1, 1 ] ) {

		B.add( new THREE.ShapeGeometry( archPath( new THREE.Shape(), sx * 6.1 - 0.85, d0, sx * 6.1 + 0.85, 2.9 ), 16 ), 'door', L( M( 0, 0, - 0.85 ) ), C( '#7a5a40' ), () => 0.7 );
		B.add( extrude( archBand( d0, 2.9, 0.85, 1.07, sx * 6.1 ), 0.12 ), 'ashlar', L( M( 0, 0, 0 ) ), trim, groundAO );
		B.add( new THREE.ShapeGeometry( archPath( new THREE.Shape(), sx * 6.1 - 0.32, 6.4, sx * 6.1 + 0.32, 8.2 ), 10 ), 'glass', L( M( 0, 0, - 0.8 ) ) );

	}

	// rose window: frame ring, spokes and hub, glass behind
	if ( hasRose ) {

	const ring = new THREE.Shape(); ring.absarc( 0, 12.2, 2.2, 0, Math.PI * 2, false );
	const inner = new THREE.Path(); inner.absarc( 0, 12.2, 1.8, 0, Math.PI * 2, true ); ring.holes.push( inner );
	B.add( extrude( ring, 0.22, 48 ), 'ashlar', L( M( 0, 0, 0 ) ), trim );
	B.add( new THREE.CircleGeometry( 1.82, 40 ), 'glass', L( M( 0, 12.2, - 0.85 ) ) );
	for ( let i = 0; i < 12; i ++ ) {

		const a = ( i / 12 ) * Math.PI * 2;
		B.add( box( 0.09, 1.5, 0.12 ).translate( 0, 1.05, 0 ), 'ashlar', L( M( 0, 12.2, - 0.45, 0, 0, a ) ), trim, () => 0.8 );

	}

	B.add( new THREE.CylinderGeometry( 0.32, 0.32, 0.18, 20 ), 'ashlar', L( M( 0, 12.2, - 0.45, 0, Math.PI / 2 ) ), trim );
	const tracery = new THREE.Shape(); tracery.absarc( 0, 12.2, 1.12, 0, Math.PI * 2, false );
	const tin = new THREE.Path(); tin.absarc( 0, 12.2, 1.0, 0, Math.PI * 2, true ); tracery.holes.push( tin );
	B.add( extrude( tracery, 0.12, 40 ), 'ashlar', L( M( 0, 0, - 0.5 ) ), trim, () => 0.85 );

	}

	// pilasters, string course, raking cornices
	for ( const px of [ - 7.75, - 4.5, 4.5, 7.75 ] ) {

		const top = Math.abs( px ) > 6 ? 11.1 : 18.1;
		B.add( box( 0.6, top - yb, 0.26 ), 'ashlar', L( M( px, ( top + yb ) / 2, 0.12 ) ), trim, groundAO );

	}

	B.add( box( 16.4, 0.3, 0.4 ), 'ashlar', L( M( 0, 9.0, 0.18 ) ), trim );
	// a row of small blind arches hung under the string course
	for ( let ax = - 7.35; ax <= 7.36; ax += 0.7 ) {

		if ( Math.abs( Math.abs( ax ) - 4.5 ) < 0.4 || Math.abs( Math.abs( ax ) - 7.75 ) < 0.3 ) continue;
		B.add( extrude( archBand( 8.25, 8.55, 0.24, 0.32, ax ), 0.1, 8 ), 'ashlar', L( M( 0, 0, 0 ) ), trim );

	}

	// a carved band across the gable
	B.add( box( 9.2, 0.22, 0.3 ), 'ashlar', L( M( 0, 15.1, 0.12 ) ), trim );
	const rake = ( x0, y0, x1, y1 ) => {

		const l = Math.hypot( x1 - x0, y1 - y0 ) + 0.45, a = Math.atan2( y1 - y0, x1 - x0 );
		B.add( box( l, 0.32, 0.5 ), 'ashlar', L( M( ( x0 + x1 ) / 2, ( y0 + y1 ) / 2 + 0.1, 0.2, 0, 0, a ) ), trim );

	};

	rake( - 4.5, 18, 0, 21 ); rake( 0, 21, 4.5, 18 ); rake( - 8, 11, - 4.5, 12.6 ); rake( 4.5, 12.6, 8, 11 );
	B.add( box( 9.4, 0.3, 0.5 ), 'ashlar', L( M( 0, 18.05, 0.2 ) ), trim );
	// iron cross on the peak
	B.add( box( 0.08, 1.4, 0.08 ), 'iron', L( M( 0, 21.9, 0 ) ) );
	B.add( box( 0.7, 0.08, 0.08 ), 'iron', L( M( 0, 22.2, 0 ) ) );

	if ( opt.front ) return;
	// steps
	for ( let i = 1; i <= 3; i ++ ) {

		const zf = - 11.6 - ( i - 1 ) * 0.8;
		const depth = zf - ( z - 0.2 );
		B.add( box( 10, 0.16 * i + 0.3, depth ), 'ashlar', M( 0, ( 0.16 * i - 0.3 ) / 2, ( zf + z - 0.2 ) / 2 ), trim, groundAO );

	}

	// nave and aisles behind the front, with roofs
	const bodyTint = C( '#efe2cc' );
	B.add( box( 9, 18.5, 26 ), 'stoneB', M( 0, 8.25, z - T - 13 ), bodyTint );
	for ( const sx of [ - 1, 1 ] ) B.add( box( 3.5, 12, 26 ), 'stoneB', M( sx * 6.25, 5, z - T - 13 ), bodyTint );
	const p = Math.atan2( 3, 4.5 );
	for ( const sx of [ - 1, 1 ] ) {

		B.add( box( 5.6, 0.1, 26.6 ), 'roofA', M( sx * 2.2, 19.6, z - T - 13, 0, 0, - sx * p ) );
		B.add( box( 4.0, 0.1, 26.6 ), 'roofA', M( sx * 6.3, 11.9, z - T - 13, 0, 0, - sx * Math.atan2( 1.6, 3.5 ) ) );

	}

}

function tower( B, opt = {} ) {

	const { x0, x1, z0, z1 } = TOWER;
	const w = x1 - x0, cx = ( x0 + x1 ) / 2, cz = ( z0 + z1 ) / 2;
	const tint = C( '#f4e6d0' );
	const trim = C( '#efdcc0' );
	const shaftTop = 24;
	B.add( box( w, shaftTop + 1, w ), 'tower', M( cx, ( shaftTop - 1 ) / 2, cz ), tint, groundAO );
	for ( const y of [ 8, 16, 24 ] ) B.add( box( w + 0.3, 0.3, w + 0.3 ), 'ashlar', M( cx, y, cz ), trim );
	// slit windows on the piazza face
	for ( const y of [ 11, 18.5 ] ) {

		B.add( new THREE.PlaneGeometry( 0.42, 1.5 ), 'glass', M( cx, y, z1 + 0.012 ) );
		B.add( box( 0.8, 0.18, 0.12 ), 'ashlar', M( cx, y + 0.84, z1 + 0.05 ), trim );
		B.add( box( 0.7, 0.1, 0.2 ), 'ashlar', M( cx, y - 0.8, z1 + 0.08 ), trim );

	}

	// belfry: four walls, each pierced by two round arches
	const bh = 6.2, by = shaftTop, t = 0.6;
	const face = ( width ) => {

		const s = new THREE.Shape();
		rectPath( s, - width / 2, by, width / 2, by + bh );
		for ( const sx of [ - 1, 1 ] ) s.holes.push( archPath( new THREE.Path(), sx * 1.15 - 0.72, by + 0.9, sx * 1.15 + 0.72, by + 4.0 ) );
		return extrude( s, t, 20 );

	};

	const fa = face( w ), fb = face( w - 2 * t );
	B.add( fa, 'tower', M( cx, 0, z1 - t ), tint );
	B.add( fa, 'tower', M( cx, 0, z0 + t, Math.PI ), tint );
	B.add( fb, 'tower', M( x1 - t, 0, cz, Math.PI / 2 ), tint );
	B.add( fb, 'tower', M( x0 + t, 0, cz, - Math.PI / 2 ), tint );
	B.add( box( w - 0.1, 0.25, w - 0.1 ), 'ashlar', M( cx, by + 0.12, cz ), trim );
	B.add( box( w + 0.4, 0.35, w + 0.4 ), 'ashlar', M( cx, by + bh + 0.17, cz ), trim );
	B.add( box( w + 0.7, 0.2, w + 0.7 ), 'ashlar', M( cx, by + bh + 0.45, cz ), trim );
	// colonnettes in the middle of each pair of arches
	for ( const [ px, pz ] of [ [ cx, z1 - t / 2 ], [ cx, z0 + t / 2 ], [ x1 - t / 2, cz ], [ x0 + t / 2, cz ] ] ) {

		B.add( new THREE.CylinderGeometry( 0.12, 0.12, 3.1, 10 ), 'ashlar', M( px, by + 2.45, pz ), trim );

	}

	// the bell and its beam
	B.add( box( w - 1.0, 0.3, 0.3 ), 'wood', M( cx, by + 4.4, cz ), C( '#8a6a4a' ) );
	const prof = [ [ 0.0, 0.0 ], [ 0.75, 0.0 ], [ 0.72, 0.12 ], [ 0.6, 0.4 ], [ 0.48, 0.9 ], [ 0.44, 1.2 ], [ 0.3, 1.3 ], [ 0.0, 1.32 ] ]
		.map( ( [ x, y ] ) => new THREE.Vector2( x, y ) );
	B.add( new THREE.LatheGeometry( prof, 28 ), 'bronze', M( cx, by + 2.9, cz ) );
	if ( opt.onion ) {

		// onion cap (San Marco's tower is described with one, and its shape here is guessed)
		const top = by + bh + 0.55;
		const on = [ [ 0.0, 0 ], [ w * 0.4, 0 ], [ w * 0.44, 0.5 ], [ w * 0.6, 1.6 ], [ w * 0.62, 2.3 ], [ w * 0.52, 3.3 ], [ w * 0.3, 4.3 ], [ w * 0.12, 5.1 ], [ 0.1, 6.0 ], [ 0.0, 6.3 ] ];
		B.add( new THREE.LatheGeometry( on.map( ( [ r, h ] ) => new THREE.Vector2( r, h ) ), 24 ), 'roofB', M( cx, top, cz ), C( '#b9c8b0' ) );
		B.add( box( 0.06, 1.3, 0.06 ), 'iron', M( cx, top + 6.8, cz ) );
		B.add( box( 0.55, 0.06, 0.06 ), 'iron', M( cx, top + 7.05, cz ) );
		return;

	}

	// pyramid roof with a finial
	const roofH = 5.2, roofR = ( w + 0.6 ) / Math.SQRT2;
	B.add( new THREE.ConeGeometry( roofR, roofH, 4, 1, true ), 'roofB', M( cx, by + bh + 0.55 + roofH / 2, cz, Math.PI / 4 ) );
	B.add( new THREE.SphereGeometry( 0.22, 12, 8 ), 'bronze', M( cx, by + bh + 0.55 + roofH + 0.1, cz ) );
	B.add( box( 0.06, 1.1, 0.06 ), 'iron', M( cx, by + bh + 0.55 + roofH + 0.75, cz ) );
	B.add( box( 0.5, 0.06, 0.06 ), 'iron', M( cx, by + bh + 0.55 + roofH + 0.95, cz ) );

}

function fountain( B ) {

	const { x, z } = FOUNTAIN;
	const stone = C( '#ece2d0' );
	const v2 = ( a ) => a.map( ( [ r, y ] ) => new THREE.Vector2( r, y ) );
	// octagonal basin built from eight straight stone walls with a coping on top
	const R0 = 2.95, side = 2 * R0 * Math.tan( Math.PI / 8 );
	for ( let i = 0; i < 8; i ++ ) {

		const a = ( i / 8 ) * Math.PI * 2;
		const cx = x + Math.sin( a ) * R0, cz = z + Math.cos( a ) * R0;
		B.add( box( side + 0.02, 0.72, 0.34 ), 'ashlar', M( cx, 0.36, cz, a ), stone, groundAO );
		B.add( box( side * 1.045 + 0.12, 0.13, 0.56 ), 'ashlar', M( x + Math.sin( a ) * ( R0 + 0.03 ), 0.785, z + Math.cos( a ) * ( R0 + 0.03 ), a ), C( '#f4ece0' ) );
		B.add( box( side * 1.06 + 0.2, 0.12, 0.5 ), 'ashlar', M( x + Math.sin( a ) * ( R0 + 0.12 ), 0.06, z + Math.cos( a ) * ( R0 + 0.12 ), a ), stone, groundAO );

	}

	B.add( new THREE.CircleGeometry( R0 / Math.cos( Math.PI / 8 ) - 0.12, 8 ), 'water', M( x, 0.6, z, Math.PI / 8, - Math.PI / 2 ) );
	// central column and upper bowl
	B.add( new THREE.LatheGeometry( v2( [ [ 0.0, 0.5 ], [ 0.55, 0.5 ], [ 0.5, 0.7 ], [ 0.34, 0.85 ], [ 0.3, 1.7 ], [ 0.42, 1.8 ], [ 0.95, 1.95 ], [ 1.15, 2.12 ], [ 1.12, 2.2 ], [ 0.95, 2.16 ], [ 0.0, 2.08 ] ] ).reverse(), 24 ), 'ashlar', M( x, 0, z ), stone );
	B.add( new THREE.CircleGeometry( 0.98, 24 ), 'water', M( x, 2.12, z, 0, - Math.PI / 2 ) );
	B.add( new THREE.LatheGeometry( v2( [ [ 0.0, 2.1 ], [ 0.16, 2.1 ], [ 0.12, 2.4 ], [ 0.2, 2.6 ], [ 0.1, 2.9 ], [ 0.0, 3.0 ] ] ).reverse(), 16 ), 'ashlar', M( x, 0, z ), stone );
	// four little bronze spouts
	for ( let i = 0; i < 4; i ++ ) {

		const a = ( i / 4 ) * Math.PI * 2;
		B.add( new THREE.CylinderGeometry( 0.03, 0.04, 0.35, 8 ), 'bronze', M( x + Math.cos( a ) * 0.32, 1.45, z + Math.sin( a ) * 0.32, - a, 0, Math.PI / 2 - 0.3 ) );

	}

}

// ---------------------------------------------------------------------------------------------
// Ground: piazza paving, the lane's cobbles and its stone curbs and gutter.
// ---------------------------------------------------------------------------------------------

function piazzaGround( B ) {

	// ends at the south row so it never covers the falling lane
	const g = new THREE.PlaneGeometry( 66, 37, 1, 1 );
	B.add( g, 'paving', M( 0, 0, - 4, 0, - Math.PI / 2 ), C( '#f4ece2' ) );
	// stone bands radiating from the fountain
	const band = C( '#cbbfa8' );
	for ( const [ dx, dz ] of [ [ 1, 0 ], [ - 1, 0 ], [ 0, 1 ], [ 0, - 1 ] ] ) {

		const len = dx ? 20 - FOUNTAIN.r : ( dz > 0 ? 14 - FOUNTAIN.z : 14 + FOUNTAIN.z - 2.4 ) - FOUNTAIN.r;
		const mid = FOUNTAIN.r + len / 2;
		const geo = new THREE.PlaneGeometry( dx ? len : 0.5, dx ? 0.5 : len );
		B.add( geo, 'ashlar', M( FOUNTAIN.x + dx * mid, 0.012, FOUNTAIN.z + dz * mid, 0, - Math.PI / 2 ), band );

	}

	const ring = new THREE.RingGeometry( 3.4, 4.1, 8, 1 );
	B.add( ring, 'ashlar', M( FOUNTAIN.x, 0.013, FOUNTAIN.z, Math.PI / 8, - Math.PI / 2 ), band );

}

function laneGround( B ) {

	const pos = [];
	const n = SAMPLES.length;
	const hwAt = ( s ) => ( s > STREET.belvedere - 1 ? 6.5 : STREET_W / 2 + 1.2 );
	for ( let i = 0; i < n - 1; i ++ ) {

		const a = streetAt( SAMPLES[ i ].s ), b = streetAt( SAMPLES[ i + 1 ].s );
		const ha = hwAt( SAMPLES[ i ].s ), hb = hwAt( SAMPLES[ i + 1 ].s );
		const al = [ a.x + a.nx * ha, a.y, a.z + a.nz * ha ], ar = [ a.x - a.nx * ha, a.y, a.z - a.nz * ha ];
		const bl = [ b.x + b.nx * hb, b.y, b.z + b.nz * hb ], br = [ b.x - b.nx * hb, b.y, b.z - b.nz * hb ];
		pos.push( ...al, ...ar, ...bl, ...ar, ...br, ...bl );

	}

	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
	g.computeVertexNormals();
	// make sure faces point up
	const nArr = g.attributes.normal;
	if ( nArr.getY( 0 ) < 0 ) {

		const p = g.attributes.position;
		for ( let i = 0; i < p.count; i += 3 ) {

			for ( let k = 0; k < 3; k ++ ) {

				const t = p.getX( i + 1 ); p.setX( i + 1, p.getX( i + 2 ) ); p.setX( i + 2, t );
				const u = p.getY( i + 1 ); p.setY( i + 1, p.getY( i + 2 ) ); p.setY( i + 2, u );
				const w = p.getZ( i + 1 ); p.setZ( i + 1, p.getZ( i + 2 ) ); p.setZ( i + 2, w );
				break;

			}

		}

		g.computeVertexNormals();

	}

	B.add( g, 'cobble', new THREE.Matrix4(), C( '#f2ebe2' ) );

	// center gutter and stone curbs across the lane, the stepped ramp of a hill town
	const gut = C( '#b8ab96' );
	for ( let s = 0.5; s < STREET.length - 0.5; s += 1.0 ) {

		const p = streetAt( s + 0.5 );
		B.add( box( 0.34, 0.06, 1.02 ), 'stoneB', M( p.x, p.y - 0.01, p.z, Math.atan2( p.tx, p.tz ), Math.atan( 0.13 ) ), gut );

	}

	for ( let s = 2.5; s < STREET.belvedere - 1; s += 3.2 ) {

		const p = streetAt( s );
		B.add( box( STREET_W + 0.6, 0.12, 0.2 ), 'stoneB', M( p.x, p.y - 0.01, p.z, Math.atan2( p.tx, p.tz ) ), gut, () => 0.9 );

	}

}

// ---------------------------------------------------------------------------------------------
// Lane houses, the passage under a house, the lookout at the bottom.
// ---------------------------------------------------------------------------------------------

function laneHouses( B, rng ) {

	const hw = STREET_W / 2;
	const [ p0, p1 ] = STREET.passage;
	for ( const side of [ 1, - 1 ] ) {

		let s = side > 0 ? 1.2 : 1.0;
		while ( s < STREET.belvedere - 2 ) {

			let len = 5.2 + rng() * 3.2;
			if ( s < p0 && s + len > p0 - 0.2 ) len = p0 - s;
			if ( s >= p0 - 0.2 && s < p1 ) {

				s = p1;
				continue;

			}

			if ( STREET.belvedere - 2 - ( s + len ) < 3.5 ) len = STREET.belvedere - 2 - s;
			if ( len < 1.5 ) {

				if ( s < p0 ) {

					s = p1;
					continue;

				}

				break;

			}
			const a = streetAt( s ), b = streetAt( s + len );
			// facade points on this side of the lane
			const A = { x: a.x + side * a.nx * hw, z: a.z + side * a.nz * hw };
			const Bp = { x: b.x + side * b.nx * hw, z: b.z + side * b.nz * hw };
			let dx = Bp.x - A.x, dz = Bp.z - A.z;
			const L = Math.hypot( dx, dz );
			dx /= L; dz /= L;
			// outward normal faces the lane: pick the perpendicular that points back to the center
			let N = { x: - dz, z: dx };
			const mid = streetAt( s + len / 2 );
			const toC = { x: mid.x - ( A.x + Bp.x ) / 2, z: mid.z - ( A.z + Bp.z ) / 2 };
			if ( N.x * toC.x + N.z * toC.z < 0 ) N = { x: dz, z: - dx };
			const R = runOf( N );
			// origin is the end of the facade that R runs away from
			const forward = R.x * dx + R.z * dz > 0;
			const ext = 0.35;
			const start = forward ? A : Bp;
			const o = { x: start.x - R.x * ext, z: start.z - R.z * ext };
			const W = L + 2 * ext;
			const sA = forward ? s : s + len, sB = forward ? s + len : s;
			const st = randomHouseStyle( rng );
			house( B, o, N, W, 9, {
				...st, rng, floors: 2 + ( rng() < 0.6 ? 1 : 0 ) + ( rng() < 0.2 ? 1 : 0 ),
				gfn: ( t ) => streetY( lerp( sA, sB, ( t * W - ext ) / L ) ),
				gableFront: rng() < 0.18,
			} );
			s += len;

		}

	}

	// the passage: a house bridging the lane on a round arch
	const sm = ( p0 + p1 ) / 2;
	const c = streetAt( sm );
	const y0 = streetY( p1 ) - 0.2;
	const Wp = 2 * ( hw + 5.5 );
	const height = 9.6;
	const shape = new THREE.Shape();
	rectPath( shape, - Wp / 2, y0 - 2.5, Wp / 2, y0 + height );
	shape.holes.push( archPath( new THREE.Path(), - hw + 0.3, y0 - 1.8, hw - 0.3, y0 + 3.4 ) );
	const ry = Math.atan2( c.tx, c.tz );
	const depth = p1 - p0;
	const Fm = M( c.x, 0, c.z, ry );
	const st = { ...randomHouseStyle( rng ), wall: 'stoneA' };
	const tint = C( '#f6ede0' );
	B.add( extrude( shape, depth, 24 ), st.wall, mul( Fm, M( 0, 0, - depth / 2 ) ), tint, ( p ) => {

		const lat = ( p.x - c.x ) * c.nx + ( p.z - c.z ) * c.nz;
		return Math.abs( lat ) < hw ? 0.55 : groundAO( p );

	} );
	B.add( extrude( archBand( y0 - 1.8, y0 + 3.4, hw - 0.3, hw + 0.05 ), 0.1, 24 ), 'ashlar', mul( Fm, M( 0, 0, depth / 2 ) ), C( '#e6dccb' ) );
	B.add( extrude( archBand( y0 - 1.8, y0 + 3.4, hw - 0.3, hw + 0.05 ), 0.1, 24 ), 'ashlar', mul( Fm, M( 0, 0, - depth / 2 - 0.1 ) ), C( '#e6dccb' ) );
	// closed shutters and sills on both faces (no see-through holes)
	for ( const face of [ 1, - 1 ] ) {

		for ( const fy of [ y0 + 5.2, y0 + 8.2 ] ) {

			for ( const fx of [ - 1.5, 1.5, - 5.0, 5.0 ] ) {

				const fz = face * ( depth / 2 + 0.03 );
				const rot = face > 0 ? 0 : Math.PI;
				B.add( box( 1.0, 1.55, 0.05 ), 'wood', mul( Fm, M( fx, fy + 0.78, fz, rot ) ), C( SHUTTER_TINTS[ Math.floor( rng() * SHUTTER_TINTS.length ) ] ) );
				B.add( box( 1.2, 0.08, 0.24 ), 'ashlar', mul( Fm, M( fx, fy - 0.04, face * ( depth / 2 + 0.1 ), rot ) ), C( '#e6dccb' ) );
				B.add( box( 1.3, 0.2, 0.06 ), 'ashlar', mul( Fm, M( fx, fy + 1.66, face * ( depth / 2 + 0.03 ), rot ) ), C( '#e6dccb' ) );

			}

		}

	}

	const yr = y0 + height + 2.2;
	for ( const sx of [ - 1, 1 ] ) {

		B.add( box( Wp + 0.4, 0.09, depth / 2 / Math.cos( 0.4 ) + 0.6 ), st.roof, mul( Fm, M( 0, yr - 1.1, sx * ( depth / 4 + 0.2 ), 0, sx * 0.4 ) ), C( '#ffffff' ) );

	}

	const tri = new THREE.Shape();
	tri.moveTo( - depth / 2, y0 + height ); tri.lineTo( depth / 2, y0 + height ); tri.lineTo( 0, y0 + height + depth / 2 * Math.tan( 0.4 ) + 0.1 ); tri.lineTo( - depth / 2, y0 + height );
	for ( const sx of [ - 1, 1 ] ) B.add( extrude( tri, 0.4 ), st.wall, mul( Fm, mul( M( sx * Wp / 2 - ( sx > 0 ? 0.4 : 0 ), 0, 0 ), M( 0, 0, 0, Math.PI / 2 ) ) ), tint );

}

function belvedere( B ) {

	const s0 = STREET.belvedere - 1.5, s1 = STREET.length;
	const tint = C( '#f0e6d6' );
	const wall = ( a, b ) => {

		const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot( dx, dz );
		const y = Math.min( a.y, b.y );
		B.add( box( l + 0.4, 1.0 + 2.0, 0.5 ), 'stoneB', M( ( a.x + b.x ) / 2, y + 0.95 - 1.0, ( a.z + b.z ) / 2, Math.atan2( dx, dz ) + Math.PI / 2 ), tint, groundAO );
		B.add( box( l + 0.5, 0.12, 0.62 ), 'ashlar', M( ( a.x + b.x ) / 2, y + 1.0, ( a.z + b.z ) / 2, Math.atan2( dx, dz ) + Math.PI / 2 ), C( '#e6dccb' ) );

	};

	const off = 4.5;
	for ( const side of [ 1, - 1 ] ) {

		for ( let s = s0; s < s1 - 0.1; s += 2 ) {

			const a = streetAt( s ), b = streetAt( Math.min( s + 2, s1 ) );
			wall( { x: a.x + side * a.nx * off, z: a.z + side * a.nz * off, y: a.y }, { x: b.x + side * b.nx * off, z: b.z + side * b.nz * off, y: b.y } );

		}

	}

	const e = streetAt( s1 );
	wall( { x: e.x + e.nx * off, z: e.z + e.nz * off, y: e.y }, { x: e.x - e.nx * off, z: e.z - e.nz * off, y: e.y } );
	// a stone bench facing the view
	const bb = streetAt( s1 - 2.6 );
	B.add( box( 2.2, 0.12, 0.5 ), 'ashlar', M( bb.x + bb.nx * 2.6, bb.y + 0.45, bb.z + bb.nz * 2.6, Math.atan2( bb.tx, bb.tz ) + Math.PI / 2 ), C( '#e6dccb' ) );
	for ( const k of [ - 0.8, 0.8 ] ) {

		B.add( box( 0.3, 0.45, 0.42 ), 'ashlar', M( bb.x + bb.nx * 2.6 + bb.tx * k, bb.y + 0.22, bb.z + bb.nz * 2.6 + bb.tz * k, Math.atan2( bb.tx, bb.tz ) + Math.PI / 2 ), C( '#e6dccb' ), groundAO );

	}

	OBSTACLES.push( { x: bb.x + bb.nx * 2.6, z: bb.z + bb.nz * 2.6, r: 1.1 } );

}

// ---------------------------------------------------------------------------------------------
// Small things: laundry over the lane, barrels, lanterns, a bench.
// ---------------------------------------------------------------------------------------------

function laundry( B, rng, s, height ) {

	const p = streetAt( s );
	const hw = STREET_W / 2;
	const y = streetY( s ) + height;
	const ax = p.x + p.nx * hw, az = p.z + p.nz * hw, bx = p.x - p.nx * hw, bz = p.z - p.nz * hw;
	const ry = Math.atan2( bx - ax, bz - az );
	const n = 12;
	for ( let i = 0; i < n; i ++ ) {

		const t0 = i / n, t1 = ( i + 1 ) / n;
		const sag = ( t ) => - 0.35 * 4 * t * ( 1 - t );
		const x0 = lerp( ax, bx, t0 ), z0 = lerp( az, bz, t0 ), x1 = lerp( ax, bx, t1 ), z1 = lerp( az, bz, t1 );
		const y0 = y + sag( t0 ), y1 = y + sag( t1 );
		const l = Math.hypot( x1 - x0, y1 - y0, z1 - z0 );
		B.add( box( 0.014, 0.014, l ), 'cord', M( ( x0 + x1 ) / 2, ( y0 + y1 ) / 2, ( z0 + z1 ) / 2, ry, - Math.atan2( y1 - y0, Math.hypot( x1 - x0, z1 - z0 ) ) ) );

	}

	const cloths = [ '#f6f2ea', '#f4efe4', '#c8635a', '#5d82ad', '#e9c55e', '#9fb78c', '#dca3ac', '#f2e2c4', '#7b9ab8' ];
	let t = 0.12;
	while ( t < 0.88 ) {

		const w = 0.35 + rng() * 0.55, h = 0.45 + rng() * 0.6;
		const tm = t + ( w / ( 2 * STREET_W ) );
		const x = lerp( ax, bx, tm ), z = lerp( az, bz, tm ), yy = y - 0.35 * 4 * tm * ( 1 - tm );
		const g = new THREE.PlaneGeometry( w, h, 4, 3 );
		const pa = g.attributes.position;
		for ( let i = 0; i < pa.count; i ++ ) pa.setZ( i, Math.sin( pa.getX( i ) * 5 + rng() ) * 0.03 + ( 0.5 - ( pa.getY( i ) / h + 0.5 ) ) * 0.04 );
		g.computeVertexNormals();
		B.add( g, 'cloth', M( x, yy - h / 2, z, ry + Math.PI / 2 ), C( cloths[ Math.floor( rng() * cloths.length ) ] ) );
		t += w / STREET_W + 0.04 + rng() * 0.06;

	}

}

function barrel( B, x, z, y ) {

	B.add( new THREE.CylinderGeometry( 0.3, 0.3, 0.82, 14 ).scale( 1, 1, 1 ), 'wood', M( x, y + 0.41, z ), C( '#a88a64' ), groundAO );
	B.add( new THREE.LatheGeometry( [ [ 0.27, 0 ], [ 0.33, 0.2 ], [ 0.35, 0.41 ], [ 0.33, 0.62 ], [ 0.27, 0.82 ] ].map( ( [ r, h ] ) => new THREE.Vector2( r, h ) ), 16 ), 'wood', M( x, y, z ), C( '#a88a64' ), groundAO );
	for ( const h of [ 0.12, 0.3, 0.52, 0.7 ] ) B.add( new THREE.TorusGeometry( h < 0.2 || h > 0.6 ? 0.315 : 0.345, 0.012, 4, 20 ), 'iron', M( x, y + h, z, 0, Math.PI / 2 ) );
	OBSTACLES.push( { x, z, r: 0.55 } );

}

function lantern( B, x, y, z, ry ) {

	const F = M( x, y, z, ry );
	B.add( box( 0.05, 0.05, 0.7 ), 'iron', mul( F, M( 0, 0, 0.35 ) ) );
	B.add( box( 0.04, 0.5, 0.04 ), 'iron', mul( F, M( 0, - 0.25, 0.04 ) ) );
	B.add( box( 0.03, 0.03, 0.5 ), 'iron', mul( F, M( 0, - 0.24, 0.27, 0, 0.75 ) ) );
	B.add( new THREE.CylinderGeometry( 0.12, 0.17, 0.42, 6, 1, true ), 'glass', mul( F, M( 0, - 0.3, 0.68 ) ) );
	B.add( new THREE.ConeGeometry( 0.2, 0.18, 6 ), 'iron', mul( F, M( 0, - 0.0, 0.68 ) ) );
	B.add( new THREE.CylinderGeometry( 0.12, 0.08, 0.08, 6 ), 'iron', mul( F, M( 0, - 0.55, 0.68 ) ) );

}

// ---------------------------------------------------------------------------------------------
// Life: potted plants, crates, a cart, a wooden bench, ivy. Its own random stream, so adding a
// prop never reshuffles the houses.
// ---------------------------------------------------------------------------------------------

function pot( B, x, y, z, s = 1, kind = 'leaves', ry = 0 ) {

	const pr = [ [ 0.0, 0 ], [ 0.13, 0 ], [ 0.17, 0.05 ], [ 0.2, 0.3 ], [ 0.23, 0.32 ], [ 0.23, 0.36 ], [ 0.19, 0.36 ], [ 0.0, 0.33 ] ];
	B.add( new THREE.LatheGeometry( pr.map( ( [ r, h ] ) => new THREE.Vector2( r * s, h * s ) ), 14 ), 'terracotta', M( x, y, z ), C( '#ffffff' ) );
	const pw = 0.62 * s, ph = 0.55 * s;
	for ( const a of [ 0, Math.PI / 3, ( 2 * Math.PI ) / 3 ] ) {

		B.add( new THREE.PlaneGeometry( pw, ph ), kind, M( x, y + 0.3 * s + ph * 0.42, z, ry + a ) );

	}

}

function crate( B, x, y, z, s, ry, tint ) {

	const F = M( x, y, z, ry );
	B.add( box( s, s, s ), 'wood', mul( F, M( 0, s / 2, 0 ) ), tint, groundAO );
	for ( const yy of [ 0.06, s - 0.06 ] ) {

		B.add( box( s + 0.03, 0.08, s + 0.03 ), 'wood', mul( F, M( 0, yy, 0 ) ), C( '#8c7454' ) );

	}

	for ( const sx of [ - 1, 1 ] ) for ( const sz of [ - 1, 1 ] ) B.add( box( 0.07, s, 0.07 ), 'wood', mul( F, M( sx * s / 2, s / 2, sz * s / 2 ) ), C( '#8c7454' ) );

}

function cart( B, x, z, ry ) {

	const y = groundY( x, z );
	const F = M( x, y, z, ry );
	const wood = C( '#b49a74' );
	B.add( box( 1.3, 0.1, 2.1 ), 'wood', mul( F, M( 0, 0.78, 0 ) ), wood );
	for ( const sx of [ - 1, 1 ] ) B.add( box( 0.06, 0.42, 2.1 ), 'wood', mul( F, M( sx * 0.64, 1.02, 0 ) ), wood );
	for ( const sz of [ - 1, 1 ] ) B.add( box( 1.3, 0.42, 0.06 ), 'wood', mul( F, M( 0, 1.02, sz * 1.03 ) ), wood );
	B.add( box( 1.6, 0.09, 0.09 ), 'wood', mul( F, M( 0, 0.6, 0.15 ) ), C( '#8c7454' ) );
	for ( const sx of [ - 1, 1 ] ) {

		const W = mul( F, M( sx * 0.82, 0.6, 0.15, 0, 0, Math.PI / 2 ) );
		B.add( new THREE.TorusGeometry( 0.56, 0.045, 6, 28 ), 'wood', mul( W, M( 0, 0, 0, 0, Math.PI / 2 ) ), C( '#6e5a42' ) );
		B.add( new THREE.TorusGeometry( 0.585, 0.02, 4, 28 ), 'iron', mul( W, M( 0, 0, 0, 0, Math.PI / 2 ) ) );
		B.add( new THREE.CylinderGeometry( 0.1, 0.1, 0.16, 10 ), 'wood', W, C( '#6e5a42' ) );
		for ( let k = 0; k < 8; k ++ ) B.add( box( 0.035, 0.035, 1.08 ), 'wood', mul( W, M( 0, 0, 0, ( k * Math.PI ) / 8 ) ), C( '#7c6648' ) );

	}

	// shafts resting on the ground in front
	for ( const sx of [ - 1, 1 ] ) B.add( box( 0.07, 0.07, 2.4 ), 'wood', mul( F, M( sx * 0.5, 0.45, - 2.0, 0, - Math.atan2( 0.7, 2.4 ) ) ), wood );
	OBSTACLES.push( { x, z, r: 1.5 } );
	const f = new THREE.Vector3( 0, 0, - 2.4 ).applyMatrix4( F );
	OBSTACLES.push( { x: f.x, z: f.z, r: 0.7 } );

}

function woodBench( B, x, z, ry ) {

	const y = groundY( x, z );
	const F = M( x, y, z, ry );
	const t = C( '#a8865e' );
	B.add( box( 1.9, 0.06, 0.42 ), 'wood', mul( F, M( 0, 0.46, 0 ) ), t );
	B.add( box( 1.9, 0.26, 0.05 ), 'wood', mul( F, M( 0, 0.78, - 0.2, 0, - 0.12 ) ), t );
	for ( const sx of [ - 0.8, 0.8 ] ) {

		B.add( box( 0.07, 0.46, 0.38 ), 'wood', mul( F, M( sx, 0.23, 0 ) ), C( '#8c6c48' ), groundAO );
		B.add( box( 0.06, 0.48, 0.06 ), 'wood', mul( F, M( sx, 0.7, - 0.2 ) ), C( '#8c6c48' ) );

	}

	OBSTACLES.push( { x, z, r: 1.0 } );

}

function ivy( B, x0, x1, y0, y1, z, rot ) {

	const w = x1 - x0, h = y1 - y0;
	// flat on the wall, a hand's width off it, climbing from the ground
	const g = new THREE.PlaneGeometry( w, h );
	B.add( g, 'ivy', mul( rot, M( ( x0 + x1 ) / 2, y0 + h / 2, z + 0.03 ) ), C( '#ffffff' ) );

}

function props( B ) {

	const r = mulberry32( 1807 );
	const kinds = [ 'flowers', 'leaves', 'flowers' ];
	for ( const s of SPOTS.balcony ) if ( r() < 0.7 ) pot( B, s.x, s.y, s.z, 0.85 + r() * 0.3, kinds[ Math.floor( r() * 3 ) ], r() * 3 );
	for ( const s of SPOTS.door ) if ( r() < 0.35 ) pot( B, s.x, s.y, s.z, 0.95 + r() * 0.3, r() < 0.5 ? 'leaves' : 'flowers', r() * 3 );
	for ( const s of SPOTS.sill ) if ( r() < 0.16 ) pot( B, s.x, s.y, s.z, 0.6, 'flowers', r() * 3 );

	// pots on the church steps
	for ( const sx of [ - 4.6, 4.6 ] ) pot( B, sx, groundY( sx, - 12.6 ), - 12.6, 1.3, 'leaves', r() * 3 );

	// a cart and its load, crates and barrels by the east houses
	cart( B, 14.6, 4.2, - 0.5 );
	crate( B, 17.8, 0, 6.2, 0.62, 0.3, C( '#c2a57c' ) );
	crate( B, 18.5, 0, 5.6, 0.62, - 0.2, C( '#b39468' ) );
	crate( B, 18.1, 0.62, 5.9, 0.55, 0.6, C( '#c9ae86' ) );
	OBSTACLES.push( { x: 18.1, z: 5.9, r: 0.9 } );
	barrel( B, 12.6, - 9.6, 0 );
	{

		const p = streetAt( 47 );
		crate( B, p.x - p.nx * 1.8, p.y, p.z - p.nz * 1.8, 0.6, 0.4, C( '#b39468' ) );
		OBSTACLES.push( { x: p.x - p.nx * 1.8, z: p.z - p.nz * 1.8, r: 0.6 } );
		const q = streetAt( 38 );
		pot( B, q.x + q.nx * 1.95, q.y, q.z + q.nz * 1.95, 1.15, 'flowers', 1 );

	}

	// a wooden bench facing the fountain
	woodBench( B, - 5.6, 7.4, Math.PI * 0.82 );

	// ivy up the house left of the church (guessed)
	ivy( B, - 14.6, - 11.4, 0, 5.8, - 13.9, new THREE.Matrix4() );

	// one more lantern bracket on the east houses
	lantern( B, 19.6, 4.1, - 3, - Math.PI / 2 );

}

// ---------------------------------------------------------------------------------------------

export function buildTown( materials ) {

	for ( const k in SPOTS ) SPOTS[ k ].length = 0;
	const B = new Builder();
	const rng = mulberry32( 18071861 );
	OBSTACLES.length = 0;

	piazzaGround( B );
	laneGround( B );
	church( B );
	tower( B );
	fountain( B );

	// piazza rows (guessed)
	row( B, rng, { x: - 20, z: 14 }, { x: 1, z: 0 }, 28, [ [ 16.6, 18.4 ] ] ); // west side, runs north
	row( B, rng, { x: 20, z: - 14 }, { x: - 1, z: 0 }, 28, [ [ 16.8, 18.6 ] ] ); // east side, runs south
	row( B, rng, { x: - 20, z: - 14 }, { x: 0, z: 1 }, 11.6, [], { floors: () => 4 } ); // north-west
	row( B, rng, { x: 14.5, z: - 14 }, { x: 0, z: 1 }, 5.5, [], { floors: () => 3 } ); // north-east
	row( B, rng, { x: 20, z: 14 }, { x: 0, z: - 1 }, 40, [ [ 23.0, 29.0 ] ], { noAlleyWalls: true } ); // south, the lane leaves at x -3..-9

	laneHouses( B, rng );
	belvedere( B );

	laundry( B, rng, 22, 7.2 );
	laundry( B, rng, 54, 6.6 );
	laundry( B, rng, 63, 7.4 );

	barrel( B, 17.6, 9.5, 0 );
	barrel( B, 17.4, 10.3, 0 );
	barrel( B, 18.2, 10.0, 0 );
	{

		const p = streetAt( 30 );
		barrel( B, p.x + p.nx * 1.85, p.z + p.nz * 1.85, p.y );

	}

	lantern( B, - 8.4, 4.2, - 13.6, 0 );
	lantern( B, 8.35, 4.2, - 13.6, 0 );
	lantern( B, - 19.6, 4.0, 6, Math.PI / 2 );
	{

		const p = streetAt( 18 );
		lantern( B, p.x - p.nx * ( STREET_W / 2 - 0.05 ), p.y + 4.0, p.z - p.nz * ( STREET_W / 2 - 0.05 ), Math.atan2( p.nx, p.nz ) );

	}

	// stone benches along the west side of the piazza
	for ( const bz of [ - 6, 9 ] ) {

		B.add( box( 0.5, 0.1, 2.2 ), 'ashlar', M( - 19.2, 0.45, bz ), C( '#e6dccb' ) );
		for ( const k of [ - 0.8, 0.8 ] ) B.add( box( 0.42, 0.45, 0.3 ), 'ashlar', M( - 19.2, 0.22, bz + k ), C( '#e6dccb' ), groundAO );
		OBSTACLES.push( { x: - 19.2, z: bz, r: 1.2 } );

	}

	props( B );

	return B.build( materials );

}


// Pieces the real-plan builder (osmtown.js) reuses.
export { C, M, mul, box, extrude, archPath, rectPath, groundAO, grime, house, randomHouseStyle, church, tower, lantern, barrel, pot, crate, cart, woodBench };
