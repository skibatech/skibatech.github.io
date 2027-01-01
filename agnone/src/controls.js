// First-person walking. PC: click to capture the mouse, WASD or arrows to walk, Shift to hurry.
// iPhone: left thumb is a joystick that walks, right thumb drags to look around.

import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

export class Walker {

	constructor( camera, dom, { groundY, walkable, start, yaw = 0, pitch = 0 } ) {

		this.camera = camera;
		this.dom = dom;
		this.groundY = groundY;
		this.walkable = walkable;
		this.pos = new THREE.Vector3( start.x, 0, start.z );
		this.eyeY = groundY( start.x, start.z ) + 1.65;
		this.yaw = yaw;
		this.pitch = pitch;
		this.vel = new THREE.Vector2();
		this.keys = new Set();
		this.bob = 0;
		this.move = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
		this.look = { id: null, x: 0, y: 0 };
		this.enabled = false;
		this.stick = document.getElementById( 'stick' );
		this.knob = this.stick ? this.stick.querySelector( '.knob' ) : null;

		this.lock = new PointerLockControls( camera, dom );
		this.lock.pointerSpeed = 0; // we turn the camera ourselves so touch and mouse share one yaw/pitch

		addEventListener( 'keydown', ( e ) => {

			this.keys.add( e.code );

		} );
		addEventListener( 'keyup', ( e ) => this.keys.delete( e.code ) );
		addEventListener( 'blur', () => this.keys.clear() );
		document.addEventListener( 'mousemove', ( e ) => {

			if ( ! this.lock.isLocked ) return;
			this.turn( e.movementX * 0.0021, e.movementY * 0.0021 );

		} );

		const opts = { passive: false };
		dom.addEventListener( 'touchstart', ( e ) => this.touchStart( e ), opts );
		dom.addEventListener( 'touchmove', ( e ) => this.touchMove( e ), opts );
		dom.addEventListener( 'touchend', ( e ) => this.touchEnd( e ), opts );
		dom.addEventListener( 'touchcancel', ( e ) => this.touchEnd( e ), opts );

	}

	turn( dx, dy ) {

		this.yaw -= dx;
		this.pitch = THREE.MathUtils.clamp( this.pitch - dy, - 1.35, 1.35 );

	}

	touchStart( e ) {

		e.preventDefault();
		for ( const t of e.changedTouches ) {

			if ( t.clientX < innerWidth / 2 && this.move.id === null ) {

				Object.assign( this.move, { id: t.identifier, ox: t.clientX, oy: t.clientY, x: 0, y: 0 } );
				if ( this.stick ) {

					this.stick.style.left = `${t.clientX}px`;
					this.stick.style.top = `${t.clientY}px`;
					this.stick.classList.add( 'on' );

				}

			} else if ( this.look.id === null ) {

				Object.assign( this.look, { id: t.identifier, x: t.clientX, y: t.clientY } );

			}

		}

	}

	touchMove( e ) {

		e.preventDefault();
		for ( const t of e.changedTouches ) {

			if ( t.identifier === this.move.id ) {

				let dx = ( t.clientX - this.move.ox ) / 55, dy = ( t.clientY - this.move.oy ) / 55;
				const l = Math.hypot( dx, dy );
				if ( l > 1 ) {

					dx /= l; dy /= l;

				}

				this.move.x = dx; this.move.y = dy;
				if ( this.knob ) this.knob.style.transform = `translate(${dx * 38}px, ${dy * 38}px)`;

			} else if ( t.identifier === this.look.id ) {

				this.turn( ( t.clientX - this.look.x ) * 0.0055, ( t.clientY - this.look.y ) * 0.0055 );
				this.look.x = t.clientX; this.look.y = t.clientY;

			}

		}

	}

	touchEnd( e ) {

		e.preventDefault();
		for ( const t of e.changedTouches ) {

			if ( t.identifier === this.move.id ) {

				Object.assign( this.move, { id: null, x: 0, y: 0 } );
				if ( this.stick ) {

					// back to its resting place at the lower left
					this.stick.classList.remove( 'on' );
					this.stick.style.left = this.stick.style.top = '';

				}
				if ( this.knob ) this.knob.style.transform = '';

			}

			if ( t.identifier === this.look.id ) this.look.id = null;

		}

	}

	update( dt ) {

		dt = Math.min( dt, 0.05 );
		const k = this.keys;
		let ix = 0, iy = 0;
		if ( this.enabled ) {

			if ( k.has( 'KeyW' ) || k.has( 'ArrowUp' ) ) iy += 1;
			if ( k.has( 'KeyS' ) || k.has( 'ArrowDown' ) ) iy -= 1;
			if ( k.has( 'KeyA' ) ) ix -= 1;
			if ( k.has( 'KeyD' ) ) ix += 1;
			if ( k.has( 'ArrowLeft' ) ) this.yaw += 1.6 * dt;
			if ( k.has( 'ArrowRight' ) ) this.yaw -= 1.6 * dt;
			ix += this.move.x;
			iy -= this.move.y;

		}

		const il = Math.hypot( ix, iy );
		if ( il > 1 ) {

			ix /= il; iy /= il;

		}

		const speed = k.has( 'ShiftLeft' ) || k.has( 'ShiftRight' ) ? 3.4 : 1.7;
		const fx = - Math.sin( this.yaw ), fz = - Math.cos( this.yaw );
		const rx = Math.cos( this.yaw ), rz = - Math.sin( this.yaw );
		const tx = ( fx * iy + rx * ix ) * speed, tz = ( fz * iy + rz * ix ) * speed;
		const a = 1 - Math.exp( - dt * 9 );
		this.vel.x += ( tx - this.vel.x ) * a;
		this.vel.y += ( tz - this.vel.y ) * a;
		const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.y * dt;
		if ( this.walkable( nx, nz ) ) {

			this.pos.x = nx; this.pos.z = nz;

		} else if ( this.walkable( nx, this.pos.z ) ) {

			this.pos.x = nx; this.vel.y *= 0.5;

		} else if ( this.walkable( this.pos.x, nz ) ) {

			this.pos.z = nz; this.vel.x *= 0.5;

		} else {

			this.vel.set( 0, 0 );

		}

		const sp = this.vel.length();
		this.bob += sp * dt * 3.6;
		const target = this.groundY( this.pos.x, this.pos.z ) + 1.65 + Math.sin( this.bob ) * 0.022 * Math.min( 1, sp / 1.7 );
		this.eyeY += ( target - this.eyeY ) * ( 1 - Math.exp( - dt * 12 ) );
		this.camera.position.set( this.pos.x, this.eyeY, this.pos.z );
		this.camera.rotation.set( this.pitch, this.yaw, Math.sin( this.bob * 0.5 ) * 0.003 * Math.min( 1, sp / 1.7 ), 'YXZ' );

	}

}
