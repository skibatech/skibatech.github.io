// A few high clouds lit warm from below, and chimney smoke. Both drawn in code, nothing downloaded.

import * as THREE from 'three';
import { fbm, smoothstep } from './util.js';

export function buildClouds( phone ) {

	const S = phone ? 256 : 512;
	const c = document.createElement( 'canvas' );
	c.width = c.height = S;
	const g = c.getContext( '2d' );
	const img = g.createImageData( S, S );
	const lit = [ 255, 196, 150 ], dark = [ 176, 150, 162 ];
	for ( let y = 0; y < S; y ++ ) for ( let x = 0; x < S; x ++ ) {

		const u = x / S, v = y / S;
		const r = Math.hypot( u - 0.5, v - 0.5 ) * 2;
		const n = fbm( u * 7, v * 7, 5, 11 );
		const d = smoothstep( 0.56, 0.78, n ) * ( 1 - smoothstep( 0.55, 0.98, r ) );
		const thick = smoothstep( 0.66, 0.9, n );
		const i = ( y * S + x ) * 4;
		for ( let k = 0; k < 3; k ++ ) img.data[ i + k ] = lit[ k ] + ( dark[ k ] - lit[ k ] ) * thick;
		img.data[ i + 3 ] = 255 * d * 0.85;

	}

	g.putImageData( img, 0, 0 );
	const tex = new THREE.CanvasTexture( c );
	tex.colorSpace = THREE.SRGBColorSpace;
	const mat = new THREE.MeshBasicMaterial( { map: tex, transparent: true, depthWrite: false, fog: false } );
	mat.color.setScalar( 1.5 );
	const mesh = new THREE.Mesh( new THREE.CircleGeometry( 3600, 48 ), mat );
	mesh.rotation.x = Math.PI / 2;
	mesh.position.set( 0, 480, 600 );
	mesh.renderOrder = - 1;
	return mesh;

}

function puffTexture() {

	const c = document.createElement( 'canvas' );
	c.width = c.height = 64;
	const g = c.getContext( '2d' );
	const gr = g.createRadialGradient( 32, 32, 2, 32, 32, 31 );
	gr.addColorStop( 0, 'rgba(255,255,255,0.9)' );
	gr.addColorStop( 0.5, 'rgba(255,255,255,0.35)' );
	gr.addColorStop( 1, 'rgba(255,255,255,0)' );
	g.fillStyle = gr;
	g.fillRect( 0, 0, 64, 64 );
	return new THREE.CanvasTexture( c );

}

export class Smoke {

	constructor( pos, count = 22 ) {

		this.group = new THREE.Group();
		this.base = new THREE.Vector3( pos.x, pos.y, pos.z );
		this.puffs = [];
		const map = puffTexture();
		for ( let i = 0; i < count; i ++ ) {

			const m = new THREE.SpriteMaterial( { map, color: '#8f857c', transparent: true, depthWrite: false, opacity: 0 } );
			const s = new THREE.Sprite( m );
			this.group.add( s );
			this.puffs.push( { s, phase: i / count, seed: Math.sin( i * 12.9898 ) * 0.5 + 0.5 } );

		}

		this.update( 0 );

	}

	update( t ) {

		for ( const p of this.puffs ) {

			const a = ( t * 0.09 + p.phase ) % 1;
			const wob = Math.sin( t * 0.7 + p.seed * 6.28 ) * 0.25 * a;
			p.s.position.set( this.base.x + a * 5.5 + wob, this.base.y + a * 6.5, this.base.z + a * 1.5 + wob * 0.5 );
			const sc = 0.5 + a * 3.4;
			p.s.scale.set( sc, sc, 1 );
			// grey enough to read against a low bright sky
			p.s.material.opacity = 0.5 * ( 1 - a ) * smoothstep( 0, 0.08, a );

		}

	}

}
