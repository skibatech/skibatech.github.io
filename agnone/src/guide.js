// The guide: named stops along the walk, the way between them, a compass with the way to the next
// stop, the plan in the map card, and the Stops list. The stops and their facts come from
// data/poi.json, and every text from it goes on screen as textContent only.

import * as THREE from 'three';

const NEAR = 12; // a stop's card opens within this many meters
const AWAY = 16; // and closes past this many
const WALKED = 3; // it closes by itself after this many meters walked since it opened
const IDLE = 8000; // or after this long, if still collapsed and untouched (touch screens)
const REARM = 20; // once closed, it opens again only after leaving beyond this many meters
const THUMBS = 240; // touch screens: the bottom this many pixels hold the two thumb rings

// ---- data: only well-formed entries count ----
const str = ( v, max = 400 ) => ( typeof v === 'string' ? v.slice( 0, max ) : '' );
export function readGuide( raw ) {

	const out = { intro: [], tagDefault: 'From town histories, not verified', stops: [] };
	if ( ! raw || typeof raw !== 'object' ) return out;
	if ( Array.isArray( raw.intro ) ) out.intro = raw.intro.slice( 0, 3 ).map( ( s ) => str( s, 120 ) ).filter( Boolean );
	if ( str( raw.tagDefault ) ) out.tagDefault = str( raw.tagDefault, 80 );
	if ( Array.isArray( raw.stops ) ) for ( const s of raw.stops.slice( 0, 20 ) ) {

		if ( ! s || ! str( s.name ) ) continue;
		const at = typeof s.at === 'string' ? s.at : ( Array.isArray( s.at ) && s.at.length === 2 && s.at.every( Number.isFinite ) ? { x: s.at[ 0 ], z: s.at[ 1 ] } : null );
		if ( ! at ) continue;
		out.stops.push( { name: str( s.name, 60 ), at, lift: Number.isFinite( s.lift ) ? THREE.MathUtils.clamp( s.lift, 1, 40 ) : 8,
			text: str( s.text ), date: str( s.date, 160 ), place: str( s.place, 120 ), tag: str( s.tag, 80 ) } );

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
	const g = new Float32Array( W * H ).fill( Infinity ), from = new Int32Array( W * H ).fill( - 1 );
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
		this.way = [];
		this.moved = false;
		const q = osm.square;
		const front = ( f ) => ( f ? { x: f.mx, z: f.mz } : null );
		const anchors = { gate: osm.gate, emidio: front( osm.emidioFront ), marco: front( osm.marcoFront ), square: q, squareEdge: { x: q.x + 14, z: q.z - 3 } };
		this.stops = data.stops.map( ( s ) => {

			const p = typeof s.at === 'string' ? anchors[ s.at ] : s.at;
			return p ? { ...s, x: p.x, z: p.z } : null;

		} ).filter( Boolean );
		// where to stand for each stop: in front of a church, else the nearest open ground
		const faces = { emidio: osm.emidioFront, marco: osm.marcoFront };
		for ( const s of this.stops ) {

			const f = typeof s.at === 'string' ? faces[ s.at ] : null;
			s.church = !! f;
			s.stand = nearestOpen( f ? osm.viewOf( f, 22 ) : s, walkable );
			// the card opens within NEAR, or from the stand in front of a church if that is farther
			s.near = Math.max( NEAR, Math.hypot( s.x - s.stand.x, s.z - s.stand.z ) + 3 );

		}

	}

	// the way through every stop in order, found once while the page loads
	async findWay( step ) {

		const offRoute = ( x, z ) => Math.min( Math.max( 0, this.osm.routeDist( x, z ) - 4 ), 40 ) * 0.06;
		let from = this.start;
		this.way = [];
		for ( const s of this.stops ) {

			const leg = await findWay( from, s.stand, this.walkable, offRoute, step );
			this.way.push( ...( this.way.length ? leg.slice( 1 ) : leg ) );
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
		this.card.addEventListener( 'click', () => {

			if ( ! this.touch || this.here < 0 ) return;
			this.touched = true;
			this.expanded = ! this.expanded;
			this.card.classList.toggle( 'open', this.expanded );

		} );
		addEventListener( 'keydown', ( e ) => {

			if ( e.code === 'Escape' && this.here >= 0 ) this.close( true );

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
		new MutationObserver( () => {

			if ( ! card.hidden ) this.drawPlan();

		} ).observe( card, { attributes: true, attributeFilter: [ 'hidden' ] } );

	}

	// jump to a stop: stand there, facing it, with the stops before it counted as seen
	goTo( i ) {

		const s = this.stops[ i ], w = this.walker, p = s.jump || s.stand;
		w.pos.set( p.x, 0, p.z );
		w.vel.set( 0, 0 );
		w.eyeY = this.groundY( p.x, p.z ) + 1.65;
		const dx = s.x - p.x, dz = s.z - p.z;
		if ( Math.hypot( dx, dz ) > 0.5 ) w.yaw = Math.atan2( - dx, - dz );
		w.pitch = s.church ? 0.2 : 0.12;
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
			if ( this.here < 0 && ! this.stops[ near ].closed ) this.show( near );

		}

		// the open card closes by itself: after a few steps, when left behind, or, still
		// collapsed and untouched on a touch screen, after a few seconds
		if ( this.here >= 0 ) {

			const s = this.stops[ this.here ];
			const walked = Math.hypot( w.pos.x - this.opened.x, w.pos.z - this.opened.z );
			const away = Math.hypot( s.x - w.pos.x, s.z - w.pos.z ) > s.near + AWAY - NEAR;
			const idle = this.touch && ! this.expanded && ! this.touched && performance.now() - this.opened.t > IDLE;
			if ( walked > WALKED || away || idle ) this.close();

		}

		// names over the landmarks: projected each frame, the next stop brighter
		const v = new THREE.Vector3();
		for ( let i = 0; i < this.stops.length; i ++ ) {

			const s = this.stops[ i ];
			v.set( s.x, this.groundY( s.x, s.z ) + s.lift, s.z ).project( cam );
			const d = Math.hypot( s.x - w.pos.x, s.z - w.pos.z );
			// the next stop shows from anywhere; others when near, and seen ones only close by
			const far = i === this.next ? 900 : ( i < this.next ? 40 : 120 );
			const sy = ( 1 - v.y ) / 2 * innerHeight;
			// on touch screens no name floats down into the thumb zones
			const on = v.z < 1 && v.z > - 1 && Math.abs( v.x ) < 1.1 && Math.abs( v.y ) < 1.1 && d < far && d > 3 && ! ( this.touch && sy > innerHeight - THUMBS );
			s.label.hidden = ! on;
			if ( ! on ) continue;
			s.label.style.transform = `translate(-50%, -100%) translate(${( ( v.x + 1 ) / 2 * innerWidth ).toFixed( 1 )}px, ${sy.toFixed( 1 )}px)`;
			s.label.classList.toggle( 'next', i === this.next );
			s.label.classList.toggle( 'seen', i < this.next && i !== this.here );

		}

		// the compass: north, and the way to the next stop
		this.needle.style.transform = `rotate(${w.yaw.toFixed( 3 )}rad)`;
		const t = this.stops[ this.next ];
		if ( t ) {

			const dx = t.x - w.pos.x, dz = t.z - w.pos.z;
			const fx = - Math.sin( w.yaw ), fz = - Math.cos( w.yaw ), rx = Math.cos( w.yaw ), rz = - Math.sin( w.yaw );
			const a = Math.atan2( dx * rx + dz * rz, dx * fx + dz * fz );
			this.arrow.style.transform = `rotate(${a.toFixed( 3 )}rad)`;
			this.arrow.hidden = false;
			const text = `${t.name}, ${Math.round( Math.hypot( dx, dz ) / 5 ) * 5} m`;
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

	}

	show( i ) {

		const s = this.stops[ i ];
		if ( ! s ) return;
		this.here = i;
		const w = this.walker;
		this.opened = { x: w.pos.x, z: w.pos.z, t: performance.now() };
		this.expanded = false;
		this.touched = false;
		this.card.classList.remove( 'open' );
		this.cardName.textContent = s.name;
		this.cardText.textContent = s.text;
		this.cardDate.textContent = s.date;
		this.cardDate.hidden = ! s.date;
		this.cardTag.textContent = [ s.tag || this.data.tagDefault, s.place ].filter( Boolean ).join( ' \u00b7 ' );
		this.card.classList.add( 'up' );

	}

	// a plain plan from the map data: streets, houses, the way, the stops and where you are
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
