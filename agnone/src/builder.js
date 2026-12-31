// Collects generated geometry per material, gives it world-scale UVs and baked vertex tint and
// shading, then merges it into one mesh per material (few draw calls, phone friendly).

import * as THREE from 'three';
import { tileOf, usesLocalUV } from './materials.js';

const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _t = new THREE.Vector3(), _b = new THREE.Vector3();
const UP = new THREE.Vector3( 0, 1, 0 );
const WHITE = new THREE.Color( 1, 1, 1 );

export class Builder {

	constructor() {

		this.buckets = new Map();

	}

	bucket( key ) {

		let b = this.buckets.get( key );
		if ( ! b ) {

			b = { p: [], n: [], uv: [], c: [] };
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
				b.p.push( _v.x, _v.y, _v.z );
				b.n.push( _n.x, _n.y, _n.z );
				if ( local ) b.uv.push( guv.getX( i ), guv.getY( i ) );
				else b.uv.push( _v.dot( _t ) / tile, _v.dot( _b ) / tile );
				const s = ao ? ao( _v, _n ) : 1;
				b.c.push( tint.r * s, tint.g * s, tint.b * s );

			}

		}

		if ( g !== geo ) g.dispose();

	}

	build( materials, { castShadow = true, receiveShadow = true } = {} ) {

		const group = new THREE.Group();
		for ( const [ key, b ] of this.buckets ) {

			const geo = new THREE.BufferGeometry();
			geo.setAttribute( 'position', new THREE.Float32BufferAttribute( b.p, 3 ) );
			geo.setAttribute( 'normal', new THREE.Float32BufferAttribute( b.n, 3 ) );
			geo.setAttribute( 'uv', new THREE.Float32BufferAttribute( b.uv, 2 ) );
			geo.setAttribute( 'color', new THREE.Float32BufferAttribute( b.c, 3 ) );
			geo.computeBoundingSphere();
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
