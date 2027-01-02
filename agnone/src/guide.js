// The guide: named stops along the walk, the way between them, a compass with the way to the next
// stop, the plan in the map card, and the Stops list. The stops and their facts come from
// data/poi.json, and every text from it goes on screen as textContent only.

import * as THREE from 'three';
import { Narrator } from './narrator.js';

const NEAR = 12; // a stop's card opens within this many meters
const AWAY = 16; // and closes past this many
const WALKED = 3; // it closes by itself after this many meters walked since it opened
const IDLE = 8000; // or after this long, if still collapsed and untouched (touch screens)
const REARM = 20; // once closed, it opens again only after leaving beyond this many meters
const THUMBS = 240; // touch screens: the bottom this many pixels hold the two thumb rings
const CLEAR = 0.8; // room the tour keeps from walls where the street allows, m
const READ = 6; // the tour reads a stop from at least this far from its landmark, m
const ROOM = 3; // where it can, the tour reads a stop with open ground this far round it, m
// Framing a landmark on a phone: the camera's vertical field is 72 degrees, and the open part of the
// screen, under the compass strip and above the tour bar, runs from about 27 degrees above the
// screen's middle to 11 below. A landmark's height (m) sets how far back the tour stands so the whole
// front fits that band, and the tilt that centers it there. Streets and squares have no height here.
const TALL = { gate: 12, emidio: 17, marco: 21, foundry: 6, square: 2 }; // the foundry: its open workshop door, not the house
// the steepest a stop looks up: 20 degrees (it was 34). Under a tall front in a narrow lane (Sant'Emidio,
// where open ground reaches only about 6 m out) the top is cut rather than the view tipped back
const PITCH_MAX = 20 * Math.PI / 180;
const BAND_UP = 25 * Math.PI / 180, BAND_MID = 7.7 * Math.PI / 180, BAND = 35 * Math.PI / 180;
function frameFor( H, d, rel ) {

	// rel: the landmark's ground less the eye's height; the front from 0.3 m above its ground to H
	const top = Math.atan2( rel + H, d ), bottom = Math.atan2( rel + 0.3, d );
	const p = top - bottom <= BAND ? ( top + bottom ) / 2 - BAND_MID : top - BAND_UP;
	// no steeper than PITCH_MAX: from close under a tall front the top is cut rather than the view skewed
	return THREE.MathUtils.clamp( p, - 0.3, PITCH_MAX );

}

function backFor( H ) {

	// the nearest distance at which a landmark of height H fits the band from eye height on level ground
	for ( let d = READ; d < 26; d += 1 ) if ( Math.atan2( H - 1.65, d ) - Math.atan2( 0.3 - 1.65, d ) <= BAND ) return d;
	return 26;

}
const PACE = 1.25; // the tour's walking pace, m/s
const LEG = 11; // a long leg is walked faster, in about this many seconds at full speed (eased in and out)
const LEG_MAX = 30; // the fastest a leg is covered, m/s (the longest leg, about 500 m, in about 20 s)
const AHEAD = 6; // the tour looks this far ahead along the way
const EASE = 3000; // a look around by hand eases back after this long, ms
const angle = ( a ) => Math.atan2( Math.sin( a ), Math.cos( a ) );

// ---- data: only well-formed entries count ----
const str = ( v, max = 400 ) => ( typeof v === 'string' ? v.slice( 0, max ) : '' );
export function readGuide( raw ) {

	const out = { intro: [], tagDefault: 'Checked against the sources named, December 31, 2026', welcome: '', stops: [] };
	if ( ! raw || typeof raw !== 'object' ) return out;
	if ( Array.isArray( raw.intro ) ) out.intro = raw.intro.slice( 0, 3 ).map( ( s ) => str( s, 120 ) ).filter( Boolean );
	if ( str( raw.tagDefault ) ) out.tagDefault = str( raw.tagDefault, 80 );
	out.welcome = str( raw.welcome, 800 ).trim();
	if ( Array.isArray( raw.stops ) ) for ( const s of raw.stops.slice( 0, 20 ) ) {

		if ( ! s || ! str( s.name ) ) continue;
		const at = typeof s.at === 'string' ? s.at : ( Array.isArray( s.at ) && s.at.length === 2 && s.at.every( Number.isFinite ) ? { x: s.at[ 0 ], z: s.at[ 1 ] } : null );
		if ( ! at ) continue;
		// id names the stop's recorded clip (audio/<id>.mp3): letters, digits and dashes only
		out.stops.push( { id: typeof s.id === 'string' && /^[a-z0-9-]{1,40}$/.test( s.id ) ? s.id : '', name: str( s.name, 60 ), at, lift: Number.isFinite( s.lift ) ? THREE.MathUtils.clamp( s.lift, 1, 40 ) : 8,
			text: str( s.text ), date: str( s.date, 240 ), place: str( s.place, 200 ), tag: str( s.tag, 80 ),
			source: str( s.source, 160 ).trim(), say: str( s.say, 1600 ).trim() } );

	}

	return out;

}

// ---- the way: a shortest walk on a 2 m grid, kept to the main streets where it can be ----
class Heap {

	constructor() {

		this.k = []; this.v = [];

	}

	push( key, val ) {

		const k = this.k, v = this.v;
		let i = k.length;
		k.push( key ); v.push( val );
		while ( i > 0 ) {

			const p = ( i - 1 ) >> 1;
			if ( k[ p ] <= key ) break;
			k[ i ] = k[ p ]; v[ i ] = v[ p ]; i = p;

		}

		k[ i ] = key; v[ i ] = val;

	}

	pop() {

		const k = this.k, v = this.v, top = v[ 0 ];
		const lk = k.pop(), lv = v.pop();
		if ( k.length ) {

			let i = 0;
			const n = k.length;
			for ( ;; ) {

				let c = 2 * i + 1;
				if ( c >= n ) break;
				if ( c + 1 < n && k[ c + 1 ] < k[ c ] ) c ++;
				if ( k[ c ] >= lk ) break;
				k[ i ] = k[ c ]; v[ i ] = v[ c ]; i = c;

			}

			k[ i ] = lk; v[ i ] = lv;

		}

		return top;

	}

	get size() {

		return this.k.length;

	}

}

async function findWay( a, b, walkable, offRoute, step ) {

	const C = 2, PAD = 120;
	const x0 = Math.min( a.x, b.x ) - PAD, z0 = Math.min( a.z, b.z ) - PAD;
	const W = Math.ceil( ( Math.max( a.x, b.x ) + PAD - x0 ) / C ) + 1, H = Math.ceil( ( Math.max( a.z, b.z ) + PAD - z0 ) / C ) + 1;
	const cell = ( p ) => Math.round( ( p.z - z0 ) / C ) * W + Math.round( ( p.x - x0 ) / C );
	const X = ( i ) => x0 + ( i % W ) * C, Z = ( i ) => z0 + Math.floor( i / W ) * C;
	const state = new Uint8Array( W * H ); // 0 not read, 1 open, 2 blocked
	const open = ( i ) => {

		if ( ! state[ i ] ) state[ i ] = walkable( X( i ), Z( i ) ) ? 1 : 2;
		return state[ i ] === 1;

	};
	// costs in full precision: a float32 store can round a cost up, and the same cell is then
	// found cheaper on every look and queued again without end
	const g = new Float64Array( W * H ).fill( Infinity ), from = new Int32Array( W * H ).fill( - 1 );
	const done = new Uint8Array( W * H );
	const s = cell( a ), t = cell( b );
	state[ s ] = 1; state[ t ] = 1;
	g[ s ] = 0;
	const heap = new Heap();
	const h = ( i ) => Math.hypot( X( i ) - b.x, Z( i ) - b.z );
	heap.push( h( s ), s );
	let n = 0;
	while ( heap.size ) {

		const i = heap.pop();
		if ( i === t ) break;
		// a cell already settled by a cheaper entry is not opened again
		if ( done[ i ] ) continue;
		done[ i ] = 1;
		if ( ( ++ n & 1023 ) === 0 ) await step();
		const ix = i % W, iz = ( i - ix ) / W;
		for ( let dz = - 1; dz <= 1; dz ++ ) for ( let dx = - 1; dx <= 1; dx ++ ) {

			if ( ! dx && ! dz ) continue;
			const jx = ix + dx, jz = iz + dz;
			if ( jx < 0 || jz < 0 || jx >= W || jz >= H ) continue;
			const j = jz * W + jx;
			if ( ! open( j ) ) continue;
			// no cutting a corner past a wall
			if ( dx && dz && ( ! open( iz * W + jx ) || ! open( jz * W + ix ) ) ) continue;
			const ng = g[ i ] + C * ( dx && dz ? Math.SQRT2 : 1 ) * ( 1 + offRoute( X( j ), Z( j ) ) );
			if ( ng < g[ j ] ) {

				g[ j ] = ng; from[ j ] = i;
				heap.push( ng + h( j ), j );

			}

		}

	}

	if ( from[ t ] < 0 ) return [ a, b ];
	const pts = [];
	for ( let i = t; i >= 0; i = from[ i ] ) pts.push( { x: X( i ), z: Z( i ) } );
	pts.reverse();
	pts[ 0 ] = a; pts[ pts.length - 1 ] = b;
	return pts;

}

// the nearest open ground to a point, looked for in widening rings
function nearestOpen( p, walkable, maxR = 30 ) {

	if ( walkable( p.x, p.z ) ) return { x: p.x, z: p.z };
	for ( let r = 1; r <= maxR; r += 1 ) for ( let k = 0; k < 16; k ++ ) {

		const a = k / 16 * Math.PI * 2, x = p.x + Math.cos( a ) * r, z = p.z + Math.sin( a ) * r;
		if ( walkable( x, z ) ) return { x, z };

	}

	return { x: p.x, z: p.z };

}

const el = ( tag, cls, parent ) => {

	const e = document.createElement( tag );
	if ( cls ) e.className = cls;
	if ( parent ) parent.appendChild( e );
	return e;

};

export class Guide {

	// osm: the built town; plan: the map data; start: where the walk begins
	constructor( { data, osm, plan, walker, camera, groundY, walkable, start, touch } ) {

		this.data = data;
		this.osm = osm;
		this.plan = plan;
		this.walker = walker;
		this.camera = camera;
		this.groundY = groundY;
		this.walkable = walkable;
		this.start = start;
		this.touch = touch;
		this.next = 0; // the next stop, in walking order
		this.here = - 1; // the stop whose card is open
		this.opened = { x: 0, z: 0, t: 0 }; // where and when it opened
		this.expanded = false; // touch screens: the full text is showing
		this.touched = false; // touch screens: the card was tapped
		// the tour: on, paused, where along the way (s, m) and how fast, the stop it walks to, and
		// a look around by hand (off), kept apart from the way it would face
		this.tour = { on: false, paused: false, mode: 'walk', s: 0, v: 0, target: 0, until: 0, h: {}, ha: {},
			yaw: 0, pitch: 0, offYaw: 0, offPitch: 0, lastYaw: 0, lastPitch: 0, lookT: 0, conn: null, cs: 0, ch: {} };
		this.way = [];
		this.moved = false;
		// the tour's voice, on unless the visitor turned it off
		this.narr = new Narrator();
		let saved = null;
		try {

			saved = localStorage.getItem( 'agnone.sound' );

		} catch ( e ) { /* not saved */ }

		this.sound = saved !== 'off';
		const q = osm.square;
		const front = ( f ) => ( f ? { x: f.mx, z: f.mz } : null );
		const anchors = { gate: osm.gate, emidio: front( osm.emidioFront ), marco: front( osm.marcoFront ), foundry: front( osm.foundryFront ), square: q, squareEdge: { x: q.x + 14, z: q.z - 3 } };
		this.stops = data.stops.map( ( s ) => {

			const p = typeof s.at === 'string' ? anchors[ s.at ] : s.at;
			return p ? { ...s, x: p.x, z: p.z } : null;

		} ).filter( Boolean );
		// where to stand for each stop: in front of a church, else the nearest open ground
		const faces = { emidio: osm.emidioFront, marco: osm.marcoFront, foundry: osm.foundryFront };
		for ( const s of this.stops ) {

			const f = typeof s.at === 'string' ? faces[ s.at ] : null;
			s.church = !! f;
			// own keys only: a stop named "constructor" is not tall
			s.tall = typeof s.at === 'string' && Object.prototype.hasOwnProperty.call( TALL, s.at ) ? TALL[ s.at ] : 0;
			s.stand = nearestOpen( f ? osm.viewOf( f, 22 ) : s, walkable );
			// the card opens within NEAR, or from the stand in front of a church if that is farther
			s.near = Math.max( NEAR, Math.hypot( s.x - s.stand.x, s.z - s.stand.z ) + 3 );
			// a church front's outward normal and half width, so the tour can stand square to it
			if ( f && f.n ) {

				s.normal = { x: f.n.x, z: f.n.z };
				s.half = Math.min( 5, ( f.len || 8 ) / 2 );

			}

		}

	}

	// the way through every stop in order, found once while the page loads
	async findWay( step ) {

		const offRoute = ( x, z ) => Math.min( Math.max( 0, this.osm.routeDist( x, z ) - 4 ), 40 ) * 0.06;
		let from = this.start;
		this.way = [];
		this.legs = [];
		for ( const s of this.stops ) {

			// the way keeps to ground with room on every side, so it never squeezes through a crack
			// between two houses; only where there is no such way does it take the plain one
			const W = this.walkable, R = 0.7;
			const roomy = ( x, z ) => W( x, z ) && W( x + R, z ) && W( x - R, z ) && W( x, z + R ) && W( x, z - R );
			let leg = await findWay( from, s.stand, roomy, offRoute, step );
			if ( leg.length <= 2 ) leg = await findWay( from, s.stand, W, offRoute, step );
			this.way.push( ...( this.way.length ? leg.slice( 1 ) : leg ) );
			this.legs.push( leg );
			from = s.stand;
			// where a jump to this stop lands: its own stand, or, when that is on top of the
			// landmark, about 9 m back along the way, so the landmark is in view and its card open
			s.jump = s.stand;
			if ( Math.hypot( s.x - s.stand.x, s.z - s.stand.z ) < 5 ) {

				let d = 0;
				for ( let i = this.way.length - 1; i > 0 && d < 9; i -- ) {

					const a = this.way[ i ], b = this.way[ i - 1 ];
					d += Math.hypot( a.x - b.x, a.z - b.z );
					s.jump = b;

				}

			}

		}

		await this.tourPath( step );

	}

	// the tour's way: each leg rounded at its corners (kept to open ground) and measured, with the
	// distance along it at which each stop is reached
	async tourPath( step ) {

		const round = ( pts ) => {

			let p = pts;
			for ( let k = 0; k < 2 && p.length > 2; k ++ ) {

				const q = [ p[ 0 ] ];
				for ( let i = 0; i < p.length - 1; i ++ ) {

					const a = p[ i ], b = p[ i + 1 ];
					for ( const t of [ 0.25, 0.75 ] ) {

						const c = { x: a.x + ( b.x - a.x ) * t, z: a.z + ( b.z - a.z ) * t };
						if ( this.walkable( c.x, c.z ) ) q.push( c );

					}

				}

				q.push( p[ p.length - 1 ] );
				p = q;

			}

			return p;

		};
		const pts = [], S = [];
		this.stopAt = [];
		this.stopLook = [];
		for ( const leg of this.legs ) {

			// one leg at a time, so the centring in a narrow lane never holds the page for long
			await step();
			// resampled every half meter; a sample that grazes a corner or a barrel moves to open ground
			const r = round( leg ), fine = [ r[ 0 ] ];
			for ( let i = 0; i < r.length - 1; i ++ ) {

				const a = r[ i ], b = r[ i + 1 ], l = Math.hypot( b.x - a.x, b.z - a.z ), n = Math.max( 1, Math.ceil( l / 0.5 ) );
				const sx = - ( b.z - a.z ) / ( l || 1 ), sz = ( b.x - a.x ) / ( l || 1 ); // sideways
				for ( let k = 1; k <= n; k ++ ) {

					let q = { x: a.x + ( b.x - a.x ) * k / n, z: a.z + ( b.z - a.z ) * k / n };
					// stepped sideways, a little at a time, to whichever side is open first
					for ( let o = 0.25; o <= 2 && ! this.walkable( q.x, q.z ); o += 0.25 ) {

						const L = { x: q.x + sx * o, z: q.z + sz * o }, R = { x: q.x - sx * o, z: q.z - sz * o };
						if ( this.walkable( L.x, L.z ) ) q = L;
						else if ( this.walkable( R.x, R.z ) ) q = R;

					}

					fine.push( q );

				}

			}

			// room to stand: each point between the ends eases away from the walls near it, up to
			// CLEAR where the street is wide enough (the camera never brushes a wall), then the
			// wobble that leaves is smoothed out, keeping only points still on open ground
			const D = [];
			for ( let k = 0; k < 12; k ++ ) D.push( [ Math.cos( k * Math.PI / 6 ), Math.sin( k * Math.PI / 6 ) ] );
			const ease = () => {

				for ( let i = 1; i < fine.length - 1; i ++ ) {

					const q = fine[ i ];
					for ( let it = 0; it < 10; it ++ ) {

						let bx = 0, bz = 0;
						for ( const d of D ) if ( ! this.walkable( q.x + d[ 0 ] * CLEAR, q.z + d[ 1 ] * CLEAR ) ) {

							bx += d[ 0 ]; bz += d[ 1 ];

						}

						const l = Math.hypot( bx, bz );
						if ( l < 1e-6 ) break;
						const nx = q.x - bx / l * 0.1, nz = q.z - bz / l * 0.1;
						if ( ! this.walkable( nx, nz ) ) break;
						q.x = nx; q.z = nz;

					}

				}

			};
			ease();
			for ( let pass = 0; pass < 3; pass ++ ) for ( let i = 1; i < fine.length - 1; i ++ ) {

				const a = fine[ i - 1 ], b = fine[ i ], c = fine[ i + 1 ];
				const x = ( a.x + 2 * b.x + c.x ) / 4, z = ( a.z + 2 * b.z + c.z ) / 4;
				if ( this.walkable( x, z ) ) {

					b.x = x; b.z = z;

				}

			}

			// smoothing can pull a point back toward a corner: ease it off again. In a lane too narrow
			// for CLEAR the pushes cancel out, so a point still close to a wall takes the spot within
			// half a meter with the most room (the middle of the lane)
			ease();
			const room = ( x, z ) => {

				for ( let r = 0.1; r <= 0.6; r += 0.1 ) for ( const d of D ) if ( ! this.walkable( x + d[ 0 ] * r, z + d[ 1 ] * r ) ) return r;
				return 0.7;

			};
			const centre = ( q ) => {

				let best = room( q.x, q.z );
				if ( best >= 0.4 ) return;
				let bx = q.x, bz = q.z;
				for ( let dx = - 0.5; dx <= 0.5; dx += 0.1 ) for ( let dz = - 0.5; dz <= 0.5; dz += 0.1 ) {

					const x = q.x + dx, z = q.z + dz;
					if ( dx * dx + dz * dz > 0.26 || ! this.walkable( x, z ) ) continue;
					const r = room( x, z );
					if ( r > best ) {

						best = r; bx = x; bz = z;

					}

				}

				q.x = bx; q.z = bz;

			};
			for ( let i = 1; i < fine.length - 1; i ++ ) centre( fine[ i ] );
			// then in order and close together: a short step that doubles back is dropped, and a gap left
			// where points bunched up is filled again, the new points centred too, so no chord
			// between two points cuts a corner
			const even = [ fine[ 0 ] ];
			for ( let i = 1; i < fine.length; i ++ ) {

				const a = even[ even.length - 1 ], b = fine[ i ], o = even[ even.length - 2 ];
				const l = Math.hypot( b.x - a.x, b.z - a.z );
				const last = i === fine.length - 1;
				if ( ! last && ( l < 0.05 || ( o && l < 0.6 && ( b.x - a.x ) * ( a.x - o.x ) + ( b.z - a.z ) * ( a.z - o.z ) < 0 ) ) ) continue;
				const n = Math.max( 1, Math.ceil( l / 0.4 ) );
				for ( let k = 1; k < n; k ++ ) {

					const q = { x: a.x + ( b.x - a.x ) * k / n, z: a.z + ( b.z - a.z ) * k / n };
					if ( this.walkable( q.x, q.z ) ) {

						centre( q );
						even.push( q );

					}

				}

				even.push( b );

			}

			// the refill can leave a small zigzag of its own: drop those too
			for ( let pass = 0; pass < 3; pass ++ ) for ( let i = even.length - 2; i >= 2; i -- ) {

				const o = even[ i - 2 ], a = even[ i - 1 ], b = even[ i ];
				if ( Math.hypot( b.x - a.x, b.z - a.z ) < 0.6 && ( b.x - a.x ) * ( a.x - o.x ) + ( b.z - a.z ) * ( a.z - o.z ) < 0 ) even.splice( i, 1 );

			}

			const first = Math.max( 0, pts.length - 1 );
			for ( const p of even ) {

				const l = pts[ pts.length - 1 ];
				const d = l ? Math.hypot( p.x - l.x, p.z - l.z ) : 0;
				if ( l && d < 0.05 ) continue;
				S.push( l ? S[ S.length - 1 ] + d : 0 );
				pts.push( p );

			}

			// where the tour stops to read, and what it faces: the nearest point of the way between
			// READ and 2 * READ short of the landmark with nothing between (the landmark's own last
			// 2 m aside); with none, the stop itself, facing on the way it came in
			const st = this.stops[ this.stopAt.length ];
			const sees = ( a ) => {

				const L = Math.hypot( st.x - a.x, st.z - a.z );
				for ( let d = 0.5; d < L - 2; d += 0.5 ) if ( ! this.walkable( a.x + ( st.x - a.x ) * d / L, a.z + ( st.z - a.z ) * d / L ) ) return false;
				return true;

			};
			// room round a point: how far open ground reaches in every direction, in half meters up to ROOM
			const roomAt = ( a ) => {

				for ( let r = 0.5; r <= ROOM; r += 0.5 ) for ( let t = 0; t < 12; t ++ ) if ( ! this.walkable( a.x + Math.cos( t * Math.PI / 6 ) * r, a.z + Math.sin( t * Math.PI / 6 ) * r ) ) return r - 0.5;
				return ROOM;

			};
			let k = pts.length - 1, look = st;
			// a tall landmark: the point of the way in sight of it that stands farthest back, up to the
			// distance that frames it whole (the way is walked back from the stop until it is past that)
			const back = st && st.tall ? backFor( st.tall ) : 0;
			let framed = false;
			if ( back > READ ) {

				// a church front is seen square enough (within 50 degrees of straight on) and whole: clear
				// lines to its middle and to both sides, not just the middle
				const square = ( a ) => {

					if ( ! st.normal ) return sees( a );
					const dx = a.x - st.x, dz = a.z - st.z, l = Math.hypot( dx, dz ) || 1;
					if ( ( dx * st.normal.x + dz * st.normal.z ) / l < 0.64 ) return false;
					const tx = - st.normal.z * st.half, tz = st.normal.x * st.half;
					const saw = ( x, z ) => {

						const L = Math.hypot( x - a.x, z - a.z );
						for ( let d = 0.5; d < L - 2; d += 0.5 ) if ( ! this.walkable( a.x + ( x - a.x ) * d / L, a.z + ( z - a.z ) * d / L ) ) return false;
						return true;

					};
					return sees( a ) && saw( st.x + tx, st.z + tz ) && saw( st.x - tx, st.z - tz );

				};
				// of those, the one with the most room round it (a wall close beside the camera fills a side
				// of a portrait screen), then the farthest back
				let best = - 1, br = - 1, bd = READ;
				for ( let i = k; i > first; i -- ) {

					const d = Math.hypot( pts[ i ].x - st.x, pts[ i ].z - st.z );
					if ( d > back + 8 ) break;
					if ( d >= READ && d <= back + 2 && square( pts[ i ] ) ) {

						const r = roomAt( pts[ i ] );
						if ( r > br || ( r === br && d > bd ) ) {

							best = i; br = r; bd = d;

						}

					}

				}

				if ( best >= 0 ) {

					k = best; framed = true;

				}

			}

			if ( ! framed && st && Math.hypot( pts[ k ].x - st.x, pts[ k ].z - st.z ) < READ ) {

				// the point between READ and 2 * READ back that sees it with the most room round it, the
				// nearest of those with equal room
				let i = k, pick = - 1, pr = - 1;
				while ( i > first && Math.hypot( pts[ i ].x - st.x, pts[ i ].z - st.z ) < READ ) i --;
				for ( ; i > first && Math.hypot( pts[ i ].x - st.x, pts[ i ].z - st.z ) <= 2 * READ; i -- ) {

					if ( ! sees( pts[ i ] ) ) continue;
					const r = roomAt( pts[ i ] );
					if ( r > pr ) {

						pick = i; pr = r;

					}

				}

				if ( pick >= 0 ) k = pick;
				else {

					// on the way it came in: a point a few meters on past the stop, in that line
					let j = k;
					while ( j > first && S[ k ] - S[ j ] < 4 ) j --;
					const dx = pts[ k ].x - pts[ j ].x, dz = pts[ k ].z - pts[ j ].z, l = Math.hypot( dx, dz ) || 1;
					look = { x: pts[ k ].x + dx / l * READ, z: pts[ k ].z + dz / l * READ };

				}

			} else if ( ! framed && st && ! sees( pts[ k ] ) ) {

				// a landmark farther off but hidden: face the way ahead toward it
				let j = k;
				while ( j > first && S[ k ] - S[ j ] < 4 ) j --;
				const dx = pts[ k ].x - pts[ j ].x, dz = pts[ k ].z - pts[ j ].z, l = Math.hypot( dx, dz ) || 1;
				look = { x: pts[ k ].x + dx / l * READ, z: pts[ k ].z + dz / l * READ };

			}

			this.stopAt.push( S[ k ] );
			if ( st ) this.stopLook.push( look );

		}

		this.path = { pts, S };

	}

	// the point at distance s along a measured way; h keeps the last segment, so a steady walk costs
	// a step or two per frame
	along( way, s, h ) {

		const { pts, S } = way;
		let i = Math.min( h.i || 0, pts.length - 2 );
		while ( i < pts.length - 2 && S[ i + 1 ] < s ) i ++;
		while ( i > 0 && S[ i ] > s ) i --;
		h.i = i;
		const a = pts[ i ], b = pts[ i + 1 ] || a, l = ( S[ i + 1 ] ?? S[ i ] ) - S[ i ];
		const t = l > 0 ? Math.min( 1, Math.max( 0, ( s - S[ i ] ) / l ) ) : 0;
		return { x: a.x + ( b.x - a.x ) * t, z: a.z + ( b.z - a.z ) * t };

	}

	// small pale stones set in the paving along the way, one every few meters
	markers() {

		const pts = [];
		let carry = 0;
		for ( let i = 0; i < this.way.length - 1; i ++ ) {

			const a = this.way[ i ], b = this.way[ i + 1 ];
			const len = Math.hypot( b.x - a.x, b.z - a.z );
			let d = carry;
			for ( ; d < len; d += 3.5 ) pts.push( { x: a.x + ( b.x - a.x ) * d / len, z: a.z + ( b.z - a.z ) * d / len } );
			carry = d - len;

		}

		const geo = new THREE.CylinderGeometry( 0.14, 0.15, 0.04, 8 );
		const mat = new THREE.MeshStandardMaterial( { color: '#d2c5ac', roughness: 1 } );
		const mesh = new THREE.InstancedMesh( geo, mat, Math.max( 1, pts.length ) );
		mesh.count = pts.length;
		const m = new THREE.Matrix4();
		pts.forEach( ( p, i ) => mesh.setMatrixAt( i, m.makeTranslation( p.x, this.groundY( p.x, p.z ) + 0.012, p.z ) ) );
		mesh.receiveShadow = true;
		mesh.frustumCulled = false;
		return mesh;

	}

	// ---- the interface ----
	mount() {

		const body = document.body;
		// floating names over the landmarks
		this.layer = el( 'div', '', body );
		this.layer.id = 'poi';
		for ( const s of this.stops ) {

			s.label = el( 'div', 'tag', this.layer );
			s.label.textContent = s.name;

		}

		// the compass and the way to the next stop
		this.compass = el( 'div', '', body );
		this.compass.id = 'compass';
		const dial = el( 'div', 'dial', this.compass );
		this.needle = el( 'div', 'needle', dial );
		el( 'span', 'n', this.needle ).textContent = 'N';
		dial.title = 'North';
		const to = el( 'div', 'to', this.compass );
		this.arrow = el( 'span', 'arrow', to );
		this.arrow.textContent = '\u2191';
		this.toText = el( 'span', 'what', to );

		// the card for the stop at hand: on touch screens a slim strip under the compass that a
		// tap opens to the full text; on a computer the full card at the bottom. Both have an X.
		this.card = el( 'div', '', body );
		this.card.id = 'poicard';
		this.cardName = el( 'div', 'name', this.card );
		this.cardText = el( 'div', 'text', this.card );
		this.cardDate = el( 'div', 'date', this.card );
		this.cardTag = el( 'div', 'tagline', this.card );
		const x = el( 'button', 'x', this.card );
		x.type = 'button';
		x.textContent = '\u00d7';
		x.setAttribute( 'aria-label', 'Close' );
		x.addEventListener( 'click', ( e ) => {

			e.stopPropagation();
			this.close( true );

		} );
		// the speaker: reads the open card aloud (outside the tour, which reads its own)
		const say = el( 'button', 'say', this.card );
		say.type = 'button';
		say.textContent = '\u{1F50A}';
		say.setAttribute( 'aria-label', 'Read this card aloud' );
		say.hidden = ! this.narr.ok;
		say.addEventListener( 'click', ( e ) => {

			e.stopPropagation();
			say.blur();
			if ( this.narr.kind === 'card' ) {

				this.narr.stop();
				return;

			}

			const st = this.stops[ this.here ];
			if ( ! st ) return;
			this.narr.unlock();
			this.narr.say( this.spoken( st ), null, 'card', false, this.narr.clipFor( st.id ) );

		} );
		this.card.addEventListener( 'click', () => {

			if ( ! this.touch || this.here < 0 ) return;
			this.touched = true;
			this.expanded = ! this.expanded;
			this.card.classList.toggle( 'open', this.expanded );

		} );
		// Esc closes the top layer first: the map card, then the Stops list, then the tour, then the card
		addEventListener( 'keydown', ( e ) => {

			if ( e.code !== 'Escape' ) return;
			const map = document.getElementById( 'mapcard' );
			if ( map && ! map.hidden ) map.hidden = true;
			else if ( this.list && ! this.list.hidden ) this.list.hidden = true;
			else if ( this.tour.on ) this.tourHalt( false );
			else if ( this.here >= 0 ) this.close( true );

		} );

		// how to move, until the first real step
		this.hint = el( 'div', '', body );
		this.hint.id = 'hint';
		this.hint.textContent = this.touch ? 'Left thumb walks, right thumb looks' : 'W A S D to walk, mouse to look';
		if ( this.touch ) {

			body.classList.add( 'touch' );
			const look = el( 'div', '', body );
			look.id = 'lookring';

		}

		// the Stops list
		const hud = document.getElementById( 'hud' );
		const btn = el( 'button', '', null );
		btn.id = 'stopsbtn';
		btn.textContent = 'Stops';
		hud.insertBefore( btn, document.getElementById( 'mapbtn' ) );
		this.mountTour( hud, btn );
		this.list = el( 'div', '', body );
		this.list.id = 'stops';
		this.list.hidden = true;
		el( 'h2', '', this.list ).textContent = 'Stops';
		this.stops.forEach( ( s, i ) => {

			const b = el( 'button', '', this.list );
			b.textContent = `${i + 1}. ${s.name}`;
			b.addEventListener( 'click', ( e ) => {

				e.stopPropagation();
				this.goTo( i );
				this.list.hidden = true;

			} );

		} );
		el( 'div', 'close', this.list ).textContent = 'Tap outside to close';
		btn.addEventListener( 'click', ( e ) => {

			e.stopPropagation();
			this.list.hidden = ! this.list.hidden;
			if ( ! this.list.hidden && document.pointerLockElement ) document.exitPointerLock();

		} );
		this.list.addEventListener( 'click', () => {

			this.list.hidden = true;

		} );

		// the plan in the map card
		const card = document.getElementById( 'mapcard' );
		this.planCanvas = el( 'canvas', 'plan', null );
		card.insertBefore( this.planCanvas, card.firstChild );
		// a tap on a stop's number goes there (the tap then closes the card as any tap on it does)
		this.planCanvas.addEventListener( 'click', ( e ) => {

			const r = this.planCanvas.getBoundingClientRect(), hit = this.planHit;
			if ( ! hit ) return;
			const x = e.clientX - r.left, y = e.clientY - r.top;
			let best = - 1, bd = 18;
			hit.forEach( ( [ sx, sy ], i ) => {

				const d = Math.hypot( sx - x, sy - y );
				if ( d < bd ) {

					bd = d; best = i;

				}

			} );
			if ( best >= 0 ) this.goTo( best );

		} );
		new MutationObserver( () => {

			if ( ! card.hidden ) this.drawPlan();

		} ).observe( card, { attributes: true, attributeFilter: [ 'hidden' ] } );

	}

	// ---- the tour: walks the way by itself, stop to stop, and reads each card ----
	mountTour( hud, stopsBtn ) {

		const body = document.body;
		const b = el( 'button', '', null );
		b.id = 'tourbtn';
		b.textContent = 'Tour';
		hud.insertBefore( b, stopsBtn );
		b.addEventListener( 'click', ( e ) => {

			e.stopPropagation();
			b.blur();
			if ( this.tour.on ) this.tourHalt( false );
			else this.tourGo();

		} );
		// Pause or Resume, Next stop and End tour, thumb-sized, clear of the thumb rings
		this.tourBar = el( 'div', '', body );
		this.tourBar.id = 'tourbar';
		this.tourBar.hidden = true;
		const btn = ( text, fn ) => {

			const x = el( 'button', '', this.tourBar );
			x.type = 'button';
			x.textContent = text;
			x.addEventListener( 'click', ( e ) => {

				e.stopPropagation();
				x.blur();
				fn();

			} );
			return x;

		};
		this.pauseBtn = btn( 'Pause', () => this.tourPause() );
		btn( 'Next stop', () => this.tourNext() );
		btn( 'End tour', () => this.tourHalt( false ) );
		this.soundBtn = btn( '', () => this.setSound( ! this.sound ) );
		this.soundBtn.classList.add( 'sound' );
		this.soundBtn.hidden = ! this.narr.ok;
		this.soundLabel();
		// a voice never goes on in a page that is leaving or out of sight
		addEventListener( 'pagehide', () => this.narr.stop() );
		document.addEventListener( 'visibilitychange', () => {

			if ( ! document.hidden ) return;
			this.narr.stop();
			// the voice is gone, so a stop shown as the slim strip shows its full text instead
			this.fullCard();

		} );
		// a recorded clip can run longer than the estimate: once its length is known, the stop being
		// read waits for it (half again its time left, as for the voice), never less than before
		this.narr.onlength = ( left ) => {

			const T = this.tour;
			if ( ! T.on || T.mode !== 'read' || this.narr.kind !== 'stop' ) return;
			const want = Math.max( 3000, left * 1.5 * 1000 );
			if ( T.paused ) T.left = Math.max( T.left || 0, want );
			else T.until = Math.max( T.until, performance.now() + want );

		};
		// a short line when walking by hand stops the tour
		this.tourMsg = el( 'div', '', body );
		this.tourMsg.id = 'tourmsg';
		this.tourMsg.hidden = true;
		// while the tour walks: where it is going, in words already on the page (hidden at a card)
		this.walkLine = el( 'div', '', body );
		this.walkLine.id = 'walkline';
		this.walkLine.hidden = true;
		this.walkFor = - 1;
		// the end of the tour
		this.tourEndCard = el( 'div', '', body );
		this.tourEndCard.id = 'tourend';
		this.tourEndCard.hidden = true;
		el( 'div', 'title', this.tourEndCard ).textContent = 'End of the tour';
		const row = el( 'div', 'row', this.tourEndCard );
		for ( const [ text, fn ] of [ [ 'Walk on your own', () => this.tourHalt( false ) ], [ 'Start again', () => this.tourGo( true ) ] ] ) {

			const x = el( 'button', '', row );
			x.type = 'button';
			x.textContent = text;
			x.addEventListener( 'click', ( e ) => {

				e.stopPropagation();
				x.blur();
				this.tourEndCard.hidden = true;
				fn();

			} );

		}

		// on a computer: Space pauses, N goes to the next stop, Esc ends
		addEventListener( 'keydown', ( e ) => {

			if ( ! this.tour.on ) return;
			if ( e.code === 'Space' ) {

				// a focused button would also take the Space as a click when the key comes up
				if ( document.activeElement instanceof HTMLButtonElement ) document.activeElement.blur();
				e.preventDefault();
				this.tourPause();

			} else if ( e.code === 'KeyN' ) this.tourNext();

		} );

	}

	// start, or go on from here: from the nearest point of the way, toward the next stop not yet seen
	async tourGo( again = false ) {

		const T = this.tour, w = this.walker, P = this.path;
		if ( ! P || P.pts.length < 2 || T.busy ) return;
		// still inside the tap that started the tour, before any wait: the one moment an iPhone
		// lets a page start speaking. The welcome is for a start from the first stop, not a resume.
		if ( this.sound && this.narr.ok ) {

			this.narr.unlock();
			if ( this.data.welcome && ( again || this.next === 0 ) ) this.narr.say( this.data.welcome, null, 'welcome', false, this.narr.clipFor( 'welcome' ) );
			else if ( this.narr.speaking ) this.narr.stop();

		}

		this.tourMsg.hidden = true;
		this.tourEndCard.hidden = true;
		if ( this.list ) this.list.hidden = true;
		let s = 0;
		if ( again ) {

			this.next = 0;
			for ( const st of this.stops ) st.closed = false;
			const p = P.pts[ 0 ];
			w.pos.set( p.x, 0, p.z );
			w.eyeY = this.groundY( p.x, p.z ) + 1.65;

		} else {

			// the nearest point of the way
			let best = Infinity;
			for ( let i = 0; i < P.pts.length; i ++ ) {

				const d = Math.hypot( P.pts[ i ].x - w.pos.x, P.pts[ i ].z - w.pos.z );
				if ( d < best ) {

					best = d; s = P.S[ i ];

				}

			}

		}

		let target = this.next;
		while ( target < this.stops.length && this.stopAt[ target ] < s - 2 ) target ++;
		if ( target >= this.stops.length ) return this.tourGo( true );
		T.conn = null;
		// off the way: a short walk back to it first, found once now
		const p = this.along( P, s, T.h );
		if ( Math.hypot( p.x - w.pos.x, p.z - w.pos.z ) > 2.5 ) {

			T.busy = true;
			const offRoute = ( x, z ) => Math.min( Math.max( 0, this.osm.routeDist( x, z ) - 4 ), 40 ) * 0.06;
			// a long search lets the page draw between its pieces; busy is cleared however it ends
			let leg;
			try {

				leg = await findWay( { x: w.pos.x, z: w.pos.z }, p, this.walkable, offRoute, () => new Promise( ( r ) => setTimeout( r, 0 ) ) );

			} finally {

				T.busy = false;

			}
			// findWay gives back the bare two ends when it found no way: walk that line only if it is open
			let clear = leg.length > 2;
			if ( ! clear ) {

				const L = Math.hypot( p.x - w.pos.x, p.z - w.pos.z );
				clear = true;
				for ( let d = 0.25; d < L && clear; d += 0.25 ) clear = this.walkable( w.pos.x + ( p.x - w.pos.x ) * d / L, w.pos.z + ( p.z - w.pos.z ) * d / L );

			}

			if ( clear ) {

				const S = [ 0 ];
				for ( let i = 1; i < leg.length; i ++ ) S.push( S[ i - 1 ] + Math.hypot( leg[ i ].x - leg[ i - 1 ].x, leg[ i ].z - leg[ i - 1 ].z ) );
				T.conn = { pts: leg, S };
				T.cs = 0;
				T.ch = {};

			} else {

				w.pos.x = p.x; w.pos.z = p.z;
				w.vel.set( 0, 0 );
				w.eyeY = this.groundY( p.x, p.z ) + 1.65;

			}

		}

		Object.assign( T, { on: true, paused: false, mode: 'walk', s, v: 0, legV: 0, target, last: { x: w.pos.x, z: w.pos.z }, yaw: w.yaw, pitch: w.pitch, offYaw: 0, offPitch: 0, lastYaw: w.yaw, lastPitch: w.pitch } );
		this.pauseBtn.textContent = 'Pause';
		this.tourBar.hidden = false;
		document.body.classList.add( 'touring' );
		if ( this.here >= 0 ) this.close();
		this.moved = true;

	}

	// stop the tour where he stands; byHand: he walked, so say how to go on
	tourHalt( byHand ) {

		const T = this.tour;
		if ( ! T.on ) return;
		T.on = false;
		T.conn = null;
		this.narr.stop();
		this.walker.vel.set( 0, 0 );
		this.tourBar.hidden = true;
		document.body.classList.remove( 'touring' );
		if ( T.mode === 'read' && this.here >= 0 ) this.close();
		if ( byHand ) {

			this.tourMsg.textContent = this.touch ? 'Tour paused. Tap Tour to go on from here.' : 'Tour paused. Click Tour to go on from here.';
			this.tourMsg.hidden = false;
			clearTimeout( this.tourMsgT );
			this.tourMsgT = setTimeout( () => {

				this.tourMsg.hidden = true;

			}, 6000 );

		}

	}

	tourPause() {

		const T = this.tour;
		if ( ! T.on ) return;
		T.paused = ! T.paused;
		// a paused reading keeps the time it had left
		if ( T.mode === 'read' ) {

			if ( T.paused ) T.left = T.until - performance.now();
			else T.until = performance.now() + ( T.left || 0 );

		}

		if ( T.paused ) this.narr.pause();
		else this.narr.resume();

		this.pauseBtn.textContent = T.paused ? 'Resume' : 'Pause';

	}

	// Next stop: at once, one stop for every press, however slowly frames come. Walking, it goes to
	// the stop ahead; reading at a stop, to the one after; at the last stop, to the end of the tour.
	tourNext() {

		const T = this.tour, w = this.walker;
		if ( ! T.on ) return;
		if ( T.paused ) this.tourPause();
		this.narr.stop();
		if ( T.mode === 'read' ) {

			if ( T.target + 1 >= this.stops.length ) {

				this.tourOn();
				return;

			}

			if ( this.here >= 0 ) this.close();
			T.target ++;

		}

		T.conn = null;
		T.mode = 'walk';
		T.s = this.stopAt[ T.target ];
		T.v = 0;
		T.legV = 0;
		const p = this.along( this.path, T.s, T.h ), st = this.stopLook[ T.target ] || this.stops[ T.target ];
		w.pos.x = p.x; w.pos.z = p.z;
		w.vel.set( 0, 0 );
		w.eyeY = this.groundY( p.x, p.z ) + 1.65;
		T.last = p;
		// a jump is a cut: it lands already facing the landmark
		if ( Math.hypot( st.x - p.x, st.z - p.z ) > 0.5 ) T.yaw = Math.atan2( - ( st.x - p.x ), - ( st.z - p.z ) );
		T.offYaw = T.offPitch = 0;
		this.tourArrive();

	}

	// each frame, before the walker moves: the tour's step along the way (a few sums, no searching)
	drive( dt ) {

		const T = this.tour, w = this.walker;
		this.walkLineSync();
		if ( ! T.on ) return;
		// by time, not by frames: a slow phone walks as far each second as a fast one, in steps of at
		// most 0.05 s, and a long stall (a hidden tab) moves half a second at most
		dt = Math.min( dt, 0.5 );
		if ( dt > 0.05 ) {

			const n = Math.ceil( dt / 0.05 );
			for ( let i = 0; i < n && T.on; i ++ ) this.drive( dt / n );
			return;

		}
		const k = w.keys;
		// walking by hand takes over at once; looking around does not
		if ( w.move.id !== null || [ 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown' ].some( ( c ) => k.has( c ) ) ) {

			this.tourHalt( true );
			return;

		}

		const now = performance.now();
		const dy = angle( w.yaw - T.lastYaw ), dp = w.pitch - T.lastPitch;
		if ( Math.abs( dy ) > 1e-5 || Math.abs( dp ) > 1e-5 ) {

			T.offYaw += dy; T.offPitch += dp; T.lookT = now;

		} else if ( now - T.lookT > EASE ) {

			const e = Math.exp( - dt * 1.2 );
			T.offYaw *= e; T.offPitch *= e;

		}

		let p = { x: w.pos.x, z: w.pos.z }, look = null, pitch = 0.04, sway = 0;
		const st = this.stops[ T.target ], face = this.stopLook[ T.target ] || st;
		if ( T.paused ) {

			w.vel.set( 0, 0 );

		} else if ( T.mode === 'walk' ) {

			let left, dir, arrived = false;
			if ( T.conn ) {

				// the short walk back to the way
				const end = T.conn.S[ T.conn.S.length - 1 ];
				left = end - T.cs + this.stopAt[ T.target ] - T.s;
				T.v = this.legPace( left, dt );
				T.cs = Math.min( end, T.cs + T.v * dt );
				p = this.along( T.conn, T.cs, T.ch );
				look = this.along( T.conn, Math.min( end, T.cs + Math.max( AHEAD, T.v * 2 ) ), {} );
				if ( T.cs >= end ) T.conn = null;

			} else {

				const end = this.stopAt[ T.target ];
				left = end - T.s;
				T.v = this.legPace( left, dt );
				T.s = Math.min( end, T.s + T.v * dt );
				p = this.along( this.path, T.s, T.h );
				look = this.along( this.path, Math.min( end + 2, T.s + Math.max( AHEAD, T.v * 2 ) ), T.ha );
				arrived = T.s >= end - 0.02;

			}

			// the last meters: the look turns toward the landmark
			if ( left < 10 && st ) {

				const f = 1 - left / 10;
				look = { x: look.x + ( face.x - look.x ) * f, z: look.z + ( face.z - look.z ) * f };

			}

			// the walker's own step adds the sway of walking, at the tour's speed
			// (a jump to the next stop is not a walk: no speed carried from it)
			dir = { x: p.x - T.last.x, z: p.z - T.last.z };
			T.last = p;
			w.pos.x = p.x; w.pos.z = p.z;
			// the sway is a walker's at any speed: the step counted at most at the walking pace
			const step = Math.hypot( dir.x, dir.z );
			if ( step > Math.max( PACE, T.v ) * dt * 3 ) w.vel.set( 0, 0 );
			else w.vel.set( dir.x / dt, dir.z / dt ).multiplyScalar( Math.min( 1, PACE * dt / ( step || 1 ) ) );
			if ( arrived ) this.tourArrive();

		} else if ( T.mode === 'read' ) {

			w.vel.set( 0, 0 );
			look = face;
			pitch = this.pitchFor( st, p );
			// after the first few seconds a slow look around, a little to each side, while the card is read
			const t = ( now - ( this.readAt || now ) ) / 1000 - 5;
			if ( t > 0 ) sway = 0.2 * Math.sin( t * Math.PI * 2 / 18 ) * Math.min( 1, t / 4 );
			if ( now > T.until ) this.tourOn();

		}

		if ( look && Math.hypot( look.x - p.x, look.z - p.z ) > 0.5 ) {

			const want = Math.atan2( - ( look.x - p.x ), - ( look.z - p.z ) ) + sway;
			T.yaw += angle( want - T.yaw ) * ( 1 - Math.exp( - dt * 1.6 * Math.max( 1, Math.sqrt( T.v / PACE ) ) ) );

		}

		T.pitch += ( pitch - T.pitch ) * ( 1 - Math.exp( - dt * 1.6 ) );
		w.yaw = T.yaw + T.offYaw;
		w.pitch = THREE.MathUtils.clamp( T.pitch + T.offPitch, - 1.35, 1.35 );
		T.lastYaw = w.yaw; T.lastPitch = w.pitch;

	}

	// the speed after dt with this many meters left: a leg's top speed is set at its start from its
	// length (the usual pace on a short one). It speeds up steadily, about two seconds to full speed
	// on a long leg, and eases down over the last meters (about 20 m at full speed; the usual pace stops as before).
	legPace( left, dt ) {

		const T = this.tour;
		if ( ! T.legV ) T.legV = THREE.MathUtils.clamp( left / LEG, PACE, LEG_MAX );
		const want = Math.min( T.legV, 0.3 + left * ( T.legV > PACE ? Math.max( 0.8, T.legV / 20 ) : 0.35 ) );
		if ( want > T.v ) return Math.min( want, T.v + Math.max( 1.5, T.legV / 2 ) * dt );
		return T.v + ( want - T.v ) * ( 1 - Math.exp( - dt * 2 ) );

	}

	// the walking line: shown while the tour walks, not paused and with no card open
	walkLineSync() {

		const T = this.tour;
		const want = T.on && ! T.paused && T.mode === 'walk' && this.here < 0 && T.target < this.stops.length ? T.target : - 1;
		if ( want === this.walkFor ) return;
		this.walkFor = want;
		this.walkLine.hidden = want < 0;
		if ( want >= 0 ) this.walkLine.textContent = 'Walking to ' + this.stops[ want ].name + ' \u00b7 Stop ' + ( want + 1 ) + ' of ' + this.stops.length;

	}

	// at a stop: face it and read its card, open in full, about a second for every three words
	tourArrive() {

		const T = this.tour, s = this.stops[ T.target ];
		T.mode = 'read';
		T.v = 0;
		T.legV = 0;
		if ( T.target >= this.next ) this.next = T.target + 1;
		s.closed = false;
		this.show( T.target );
		this.touched = true;
		// on a phone with the voice on, the card stays a slim strip (name and source) so the landmark
		// stays in view while it is read aloud; a tap opens the full text. Without a voice, the full card.
		if ( this.touch && this.sound && this.narr.ok ) this.card.classList.add( 'listen' );
		else {

			this.expanded = true;
			this.card.classList.add( 'open' );

		}
		const words = [ s.name, s.text, s.date ].join( ' ' ).split( /\s+/ ).filter( Boolean ).length;
		const now = performance.now();
		this.readAt = now;
		T.until = now + Math.max( 6, words / 3 ) * 1000;
		// with the voice on, the tour waits for it to finish, then two seconds more; never longer than
		// half again the time it should take (a voice that never ends cannot hold the tour)
		if ( this.sound && this.narr.ok ) {

			const text = this.spoken( s ), target = T.target;
			const append = this.narr.kind === 'welcome' && this.narr.speaking;
			const cap = ( ( append ? this.narr.left() : 0 ) + Narrator.estimate( text ) ) * 1.5 * 1000;
			const read = now + Math.max( 6, words / 3 ) * 1000;
			// done: two seconds after the voice; a voice that never really spoke leaves the reading timer
			const done = ( spoke ) => {

				if ( ! T.on || T.mode !== 'read' || T.target !== target || T.paused ) return;
				if ( ! spoke ) this.fullCard(); // no voice after all: the text, in full
				const t = performance.now() + 2000;
				T.until = Math.min( T.until, spoke ? t : Math.max( t, read ) );

			};
			if ( this.narr.say( text, done, 'stop', append, this.narr.clipFor( s.id ) ) ) T.until = now + Math.max( 3000, cap );

		}

	}

	// the strip (voice on) becomes the full card when the voice goes: Sound turned off, or a voice that fails
	fullCard() {

		if ( this.here < 0 || ! this.card.classList.contains( 'listen' ) ) return;
		this.card.classList.remove( 'listen' );
		this.expanded = true;
		this.card.classList.add( 'open' );

	}

	// what the voice says at a stop: its own narration, or the card's name, text and date line
	spoken( s ) {

		if ( s.say ) return s.say;
		return [ s.name, s.text, s.date ].filter( Boolean ).map( ( t ) => ( /[.!?]["')\]]*$/.test( t ) ? t : t + '.' ) ).join( ' ' );

	}

	soundLabel() {

		// a speaker, thumb-sized, so four buttons fit across a phone
		this.soundBtn.textContent = this.sound ? '\u{1F50A}' : '\u{1F507}';
		this.soundBtn.setAttribute( 'aria-label', this.sound ? 'Sound on (tap to turn off)' : 'Sound off (tap to turn on)' );
		this.soundBtn.title = this.sound ? 'Sound on' : 'Sound off';
		this.soundBtn.setAttribute( 'aria-pressed', String( this.sound ) );

	}

	// Sound on or off, saved. Off stops the voice; a stop being read then waits only for the
	// reading timer, as it would with no voice.
	setSound( on ) {

		this.sound = on;
		try {

			localStorage.setItem( 'agnone.sound', on ? 'on' : 'off' );

		} catch ( e ) { /* not saved */ }

		this.soundLabel();
		if ( on ) {

			this.narr.unlock();
			return;

		}

		this.fullCard();

		this.narr.stop();
		const T = this.tour, s = this.stops[ T.target ];
		if ( T.on && T.mode === 'read' && s ) {

			const words = [ s.name, s.text, s.date ].join( ' ' ).split( /\s+/ ).filter( Boolean ).length;
			const read = this.readAt + Math.max( 6, words / 3 ) * 1000;
			if ( T.paused ) T.left = Math.min( T.left || 0, Math.max( 2000, read - performance.now() ) );
			else T.until = Math.min( T.until, Math.max( performance.now() + 2000, read ) );

		}

	}

	// reading done: close the card and walk on, or end at the last stop
	tourOn() {

		const T = this.tour;
		this.narr.stop();
		if ( this.here >= 0 ) this.close();
		if ( T.target + 1 >= this.stops.length ) {

			this.tourHalt( false );
			this.tourEndCard.hidden = false;
			return;

		}

		T.target ++;
		T.mode = 'walk';

	}

	// jump to a stop: stand there, facing it, with the stops before it counted as seen
	goTo( i ) {

		if ( this.tour.on ) this.tourHalt( false );
		const s = this.stops[ i ], w = this.walker, p = s.jump || s.stand;
		w.pos.set( p.x, 0, p.z );
		w.vel.set( 0, 0 );
		w.eyeY = this.groundY( p.x, p.z ) + 1.65;
		const dx = s.x - p.x, dz = s.z - p.z;
		if ( Math.hypot( dx, dz ) > 0.5 ) w.yaw = Math.atan2( - dx, - dz );
		w.pitch = this.pitchFor( s, p );
		this.next = i;
		this.moved = true;
		// picked from Stops: its card opens, even if it was closed before
		s.closed = false;
		this.show( i );

	}

	update() {

		const w = this.walker, cam = this.camera;
		if ( ! this.moved && Math.hypot( w.pos.x - this.start.x, w.pos.z - this.start.z ) > 1.5 ) this.moved = true;
		this.hint.classList.toggle( 'gone', this.moved || this.here >= 0 );
		document.body.classList.toggle( 'moved', this.moved );

		// arriving: the stop's card opens, and the next stop is the one after it
		let near = - 1, nd = Infinity;
		this.stops.forEach( ( s, i ) => {

			const d = Math.hypot( s.x - w.pos.x, s.z - w.pos.z );
			if ( d < nd ) {

				nd = d; near = i;

			}

			// a closed card opens again only after leaving and coming back
			if ( s.closed && d > Math.max( REARM, s.near + AWAY - NEAR ) ) s.closed = false;

		} );
		if ( near >= 0 && nd < this.stops[ near ].near ) {

			if ( near >= this.next ) this.next = near + 1;
			// an open card is never swapped for another: it closes first (X, steps, time or leaving)
			if ( this.here < 0 && ! this.stops[ near ].closed && ! this.tour.on ) this.show( near );

		}

		// the open card closes by itself: after a few steps, when left behind, or, still
		// collapsed and untouched on a touch screen, after a few seconds
		if ( this.here >= 0 ) {

			const s = this.stops[ this.here ];
			const walked = Math.hypot( w.pos.x - this.opened.x, w.pos.z - this.opened.z );
			// the tour reading this stop keeps its card, however far back it stands to frame the landmark
			const reading = this.tour.on && this.tour.mode === 'read' && this.tour.target === this.here;
			const away = ! reading && Math.hypot( s.x - w.pos.x, s.z - w.pos.z ) > s.near + AWAY - NEAR;
			const idle = this.touch && ! this.expanded && ! this.touched && performance.now() - this.opened.t > IDLE;
			if ( walked > WALKED || away || idle ) this.close();

		}

		// names over the landmarks: projected each frame, the next stop brighter
		const v = new THREE.Vector3();
		// and none over the tour's buttons: a name whose box would cross the bar is not shown
		const bar = this.tour.on && ! this.tourBar.hidden ? this.tourBar.getBoundingClientRect() : null;
		for ( let i = 0; i < this.stops.length; i ++ ) {

			const s = this.stops[ i ];
			v.set( s.x, this.groundY( s.x, s.z ) + s.lift, s.z ).project( cam );
			const d = Math.hypot( s.x - w.pos.x, s.z - w.pos.z );
			// the next stop shows from anywhere; others when near, and seen ones only close by
			const far = i === this.next ? 900 : ( i < this.next ? 40 : 120 );
			const sy = ( 1 - v.y ) / 2 * innerHeight;
			// on touch screens no name floats down into the thumb zones
			const sx = ( v.x + 1 ) / 2 * innerWidth;
			// the name's box, roughly: about 8 px a letter, 24 px high with its 10 px stem below
			const hw = s.name.length * 4 + 14;
			const onBar = !! bar && sx - hw < bar.right + 6 && sx + hw > bar.left - 6 && sy - 34 < bar.bottom + 6 && sy > bar.top - 6;
			const on = v.z < 1 && v.z > - 1 && Math.abs( v.x ) < 1.1 && Math.abs( v.y ) < 1.1 && d < far && d > 3 && ! ( this.touch && sy > innerHeight - THUMBS ) && ! onBar;
			s.label.hidden = ! on;
			if ( ! on ) continue;
			s.label.style.transform = `translate(-50%, -100%) translate(${sx.toFixed( 1 )}px, ${sy.toFixed( 1 )}px)`;
			s.label.classList.toggle( 'next', i === this.next );
			s.label.classList.toggle( 'seen', i < this.next && i !== this.here );

		}

		// the compass: north, and the way to the next stop
		this.needle.style.transform = `rotate(${w.yaw.toFixed( 3 )}rad)`;
		const t = this.stops[ this.tour.on ? this.tour.target : this.next ];
		if ( t ) {

			const dx = t.x - w.pos.x, dz = t.z - w.pos.z;
			const fx = - Math.sin( w.yaw ), fz = - Math.cos( w.yaw ), rx = Math.cos( w.yaw ), rz = - Math.sin( w.yaw );
			const a = Math.atan2( dx * rx + dz * rz, dx * fx + dz * fz );
			this.arrow.style.transform = `rotate(${a.toFixed( 3 )}rad)`;
			this.arrow.hidden = false;
			// on the tour: "at" while stopped at a stop, "next" while walking to it
			const at = this.tour.on && this.tour.mode === 'read', last = at && this.tour.target === this.stops.length - 1;
			const text = at ? `Tour: at ${t.name}${last ? ', last stop' : ''}` : this.tour.on ? `Tour: next, ${t.name}` : `${t.name}, ${Math.round( Math.hypot( dx, dz ) / 5 ) * 5} m`;
			if ( this.toText.textContent !== text ) this.toText.textContent = text;

		} else {

			this.arrow.hidden = true;
			this.toText.textContent = 'Every stop seen';

		}

	}

	// close the open card; it stays closed until the walker has left and come back. Closed by
	// hand (X or Esc), every other stop in reach stays closed too, so no card pops up in its place.
	close( byHand = false ) {

		const s = this.stops[ this.here ];
		if ( s ) s.closed = true;
		if ( byHand ) {

			const w = this.walker;
			for ( const o of this.stops ) if ( Math.hypot( o.x - w.pos.x, o.z - w.pos.z ) < o.near ) o.closed = true;

		}

		this.here = - 1;
		this.expanded = false;
		this.card.classList.remove( 'up', 'open' );
		if ( this.narr.kind === 'card' ) this.narr.stop();

	}

	show( i ) {

		const s = this.stops[ i ];
		if ( ! s ) return;
		this.here = i;
		const w = this.walker;
		this.opened = { x: w.pos.x, z: w.pos.z, t: performance.now() };
		this.expanded = false;
		this.touched = false;
		this.card.classList.remove( 'open', 'listen' );
		this.cardName.textContent = s.name;
		this.cardText.textContent = s.text;
		this.cardDate.textContent = s.date;
		this.cardDate.hidden = ! s.date;
		// a checked source replaces the tag; the default shows only with neither
		this.cardTag.textContent = [ s.source || s.tag || this.data.tagDefault, s.place ].filter( Boolean ).join( ' \u00b7 ' );
		if ( this.narr.kind === 'card' ) this.narr.stop();
		this.card.classList.add( 'up' );

	}

	// a plain plan from the map data: streets, houses, the way, the stops and where you are
	// the tilt that frames a stop's landmark in the open part of the screen, seen from p
	pitchFor( st, p ) {

		if ( ! st ) return 0.12;
		if ( ! st.tall ) return st.church ? 0.2 : 0.12;
		const d = Math.max( 1, Math.hypot( st.x - p.x, st.z - p.z ) );
		return frameFor( st.tall, d, this.groundY( st.x, st.z ) - ( this.groundY( p.x, p.z ) + 1.65 ) );

	}

	drawPlan() {

		const cv = this.planCanvas, dpr = Math.min( devicePixelRatio, 2 );
		const W = cv.clientWidth || 300, H = cv.clientHeight || 240;
		cv.width = Math.round( W * dpr ); cv.height = Math.round( H * dpr );
		const c = cv.getContext( '2d' );
		c.setTransform( dpr, 0, 0, dpr, 0, 0 );
		c.fillStyle = '#2a1f16';
		c.fillRect( 0, 0, W, H );
		// the frame holds the way with a margin, north up
		let x0 = Infinity, x1 = - Infinity, z0 = Infinity, z1 = - Infinity;
		for ( const p of [ ...this.way, ...this.stops ] ) {

			x0 = Math.min( x0, p.x ); x1 = Math.max( x1, p.x ); z0 = Math.min( z0, p.z ); z1 = Math.max( z1, p.z );

		}

		if ( ! Number.isFinite( x0 ) ) return;
		const m = 30;
		const k = Math.min( W / ( x1 - x0 + 2 * m ), H / ( z1 - z0 + 2 * m ) );
		const ox = W / 2 - ( x0 + x1 ) / 2 * k, oz = H / 2 - ( z0 + z1 ) / 2 * k;
		const P = ( p ) => [ ox + p.x * k, oz + p.z * k ];
		c.fillStyle = 'rgba(243,231,210,0.14)';
		for ( const b of this.plan.buildings ) {

			c.beginPath();
			b.pts.forEach( ( p, i ) => ( i ? c.lineTo( ...P( p ) ) : c.moveTo( ...P( p ) ) ) );
			c.fill();

		}

		c.strokeStyle = 'rgba(243,231,210,0.32)';
		c.lineCap = c.lineJoin = 'round';
		for ( const s of this.plan.streets ) {

			c.lineWidth = Math.max( 1, s.hw * 2 * k );
			c.beginPath();
			s.pts.forEach( ( p, i ) => ( i ? c.lineTo( ...P( p ) ) : c.moveTo( ...P( p ) ) ) );
			c.stroke();

		}

		c.strokeStyle = '#e8b76a';
		c.lineWidth = 2;
		c.setLineDash( [ 5, 4 ] );
		c.beginPath();
		this.way.forEach( ( p, i ) => ( i ? c.lineTo( ...P( p ) ) : c.moveTo( ...P( p ) ) ) );
		c.stroke();
		c.setLineDash( [] );
		c.font = '11px Georgia, serif';
		c.textBaseline = 'middle';
		this.planHit = this.stops.map( ( s ) => P( s ) );
		this.stops.forEach( ( s, i ) => {

			const [ x, y ] = P( s );
			c.fillStyle = i === this.next ? '#ffd890' : '#e8b76a';
			c.beginPath();
			c.arc( x, y, 7, 0, Math.PI * 2 );
			c.fill();
			c.fillStyle = '#20160e';
			c.textAlign = 'center';
			c.fillText( String( i + 1 ), x, y + 0.5 );

		} );
		// you are here, with a tick for the way you face
		const w = this.walker, [ yx, yy ] = P( w.pos );
		c.strokeStyle = '#ff6a4a';
		c.lineWidth = 2;
		c.beginPath();
		c.moveTo( yx, yy );
		c.lineTo( yx - Math.sin( w.yaw ) * 12, yy - Math.cos( w.yaw ) * 12 );
		c.stroke();
		c.fillStyle = '#ff6a4a';
		c.beginPath();
		c.arc( yx, yy, 5, 0, Math.PI * 2 );
		c.fill();
		c.fillStyle = 'rgba(243,231,210,0.85)';
		c.textAlign = 'left';
		c.fillText( 'you are here', yx + 9, yy );
		c.textAlign = 'right';
		c.fillText( 'N \u2191', W - 8, 12 );

	}

}
