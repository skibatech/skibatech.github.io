// Collects generated geometry per material, gives it world-scale UVs and baked vertex tint and
// shading, then merges it into one mesh per material (few draw calls, phone friendly).

import * as THREE from 'three';
import { tileOf, usesLocalUV, SETS } from './materials.js';

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _t = new THREE.Vector3(), _b = new THREE.Vector3();
const UP = new THREE.Vector3( 0, 1, 0 );
const WHITE = new THREE.Color( 1, 1, 1 );

// A growing Float32Array: half the memory of a plain number array and no copy at build time.
class F32 {

	constructor() {

		this.a = new Float32Array( 96 ); this.n = 0;

	}

	grow( k ) {

		if ( this.n + k <= this.a.length ) return;
		const b = new Float32Array( this.a.length * 2 );
		b.set( this.a.subarray( 0, this.n ) );
		this.a = b;

	}

	push3( x, y, z ) {

		this.grow( 3 );
		this.a[ this.n ++ ] = x; this.a[ this.n ++ ] = y; this.a[ this.n ++ ] = z;

	}

	push2( x, y ) {

		this.grow( 2 );
		this.a[ this.n ++ ] = x; this.a[ this.n ++ ] = y;

	}

	done() {

		return this.a.slice( 0, this.n );

	}

}

// Once a buffer is on the graphics card the page never reads it again: let the copy go.
function release() {

	this.array = null;

}

export class Builder {

	constructor() {

		this.buckets = new Map();

	}

	bucket( key ) {

		let b = this.buckets.get( key );
		if ( ! b ) {

			b = { p: new F32(), n: new F32(), uv: new F32(), c: new F32() };
			this.buckets.set( key, b );

		}

		return b;

	}

	// geo: any BufferGeometry with normals. tint: THREE.Color. ao(worldPos, worldNormal) -> 0..1.
	add( geo, key, matrix, tint = WHITE, ao = null ) {

		let g = geo.index ? geo.toNonIndexed() : geo;
		if ( ! g.attributes.normal ) g.computeVertexNormals();
		const pos = g.attributes.position, nor = g.attributes.normal, guv = g.attributes.uv;
		const local = usesLocalUV( key ) && guv;
		// ground is mapped straight down from above: every piece of street, square and lane then shares
		// one grid of setts, with no seam where a street ribbon, a joint disc and the ground under them meet
		// (mapped along the slope, the texture shifted with each piece's tilt and height)
		const flat = !! ( SETS[ key ] && SETS[ key ].ground );
		const nm = new THREE.Matrix3().getNormalMatrix( matrix );
		const flip = matrix.determinant() < 0;
		const b = this.bucket( key );
		const tile = tileOf( key );
		const count = pos.count;
		for ( let tri = 0; tri < count; tri += 3 ) {

			const order = flip ? [ 0, 2, 1 ] : [ 0, 1, 2 ];
			for ( const k of order ) {

				const i = tri + k;
				_v.fromBufferAttribute( pos, i ).applyMatrix4( matrix );
				_n.fromBufferAttribute( nor, i ).applyMatrix3( nm ).normalize();
				// World-scale UVs: u runs along the surface horizontally, v up the surface.
				if ( Math.abs( _n.y ) > 0.92 ) _t.set( 1, 0, 0 );
				else _t.crossVectors( UP, _n ).normalize();
				_b.crossVectors( _n, _t );
				b.p.push3( _v.x, _v.y, _v.z );
				b.n.push3( _n.x, _n.y, _n.z );
				if ( local ) b.uv.push2( guv.getX( i ), guv.getY( i ) );
				else if ( flat ) b.uv.push2( _v.x / tile, - _v.z / tile );
				else b.uv.push2( _v.dot( _t ) / tile, _v.dot( _b ) / tile );
				const s = ao ? ao( _v, _n ) : 1;
				b.c.push3( tint.r * s, tint.g * s, tint.b * s );

			}

		}

		if ( g !== geo ) g.dispose();

	}

	build( materials, { castShadow = true, receiveShadow = true, freeAfterUpload = false } = {} ) {

		const group = new THREE.Group();
		for ( const [ key, b ] of this.buckets ) {

			const geo = new THREE.BufferGeometry();
			geo.setAttribute( 'position', new THREE.BufferAttribute( b.p.done(), 3 ) );
			geo.setAttribute( 'normal', new THREE.BufferAttribute( b.n.done(), 3 ) );
			geo.setAttribute( 'uv', new THREE.BufferAttribute( b.uv.done(), 2 ) );
			geo.setAttribute( 'color', new THREE.BufferAttribute( b.c.done(), 3 ) );
			geo.computeBoundingSphere();
			if ( freeAfterUpload ) for ( const a of Object.values( geo.attributes ) ) a.onUpload( release );
			const mesh = new THREE.Mesh( geo, materials[ key ] );
			mesh.name = key;
			mesh.castShadow = castShadow && key !== 'glass' && key !== 'water' && key !== 'grime' && key !== 'ivy';
			mesh.receiveShadow = receiveShadow && key !== 'grime';
			if ( key === 'grime' ) mesh.renderOrder = 1;
			mesh.matrixAutoUpdate = false;
			group.add( mesh );

		}

		this.buckets.clear();
		return group;

	}

}
