// The hill under the town, the valley, and the distant mountains (generic Apennine-like relief,
// not a survey). Aerial haze comes from the shared fog shader.

import * as THREE from 'three';
import { fbm, ridged, smoothstep, lerp } from './util.js';
import { PIAZZA, nearestStreet, streetY } from './layout.js';

const CENTER = { x: 0, z: 30 };

// A real plan supplies the near ground (town ridge and slopes, guessed) and the center.
let near = null, nearEdge = null;
// edge (optional): meters to the edge of real height data. Where given, the real ground is used
// inside it, blending to the generic relief over its last 800 m.
export function setTerrainNear( fn, center, edge = null ) {

	near = fn; nearEdge = edge;
	CENTER.x = center.x; CENTER.z = center.z;

}

function distRect( x, z, r, m ) {

	const dx = Math.max( r.x0 - m - x, 0, x - r.x1 - m );
	const dz = Math.max( r.z0 - m - z, 0, z - r.z1 - m );
	return Math.hypot( dx, dz );

}

export function terrainY( x, z ) {

	if ( near ) {

		const r0 = Math.hypot( x - CENTER.x, z - CENTER.z );
		const v = - 330 + ( fbm( x / 700, z / 700, 4, 3 ) - 0.5 ) * 80 + smoothstep( 500, 1700, r0 ) * ( fbm( x / 380, z / 380, 4, 5 ) - 0.3 ) * 160;
		const mt = smoothstep( 2200, 5200, r0 ) * ( 420 + 760 * ridged( x / 2600, z / 2600, 5, 11 ) );
		if ( nearEdge ) {

			const e = nearEdge( x, z );
			const generic = Math.max( - 420, v + mt );
			if ( e <= 0 ) return generic;
			return lerp( generic, near( x, z ), smoothstep( 0, 800, e ) );

		}

		return Math.max( near( x, z ), v + mt );

	}

	const dP = distRect( x, z, PIAZZA, 12 );
	const q = nearestStreet( x, z );
	const dS = Math.max( 0, q.dist - 11 );
	const town = dP < dS ? 0 : streetY( Math.min( q.s, 200 ) );
	const d = Math.min( dP, dS );
	let h = town - 3 - Math.pow( d, 1.1 ) * 0.62 + ( fbm( x / 60, z / 60, 3, 7 ) - 0.5 ) * Math.min( d, 40 ) * 0.3;
	const r = Math.hypot( x - CENTER.x, z - CENTER.z );
	const valley = - 330 + ( fbm( x / 700, z / 700, 4, 3 ) - 0.5 ) * 80 + smoothstep( 300, 1500, r ) * ( fbm( x / 380, z / 380, 4, 5 ) - 0.3 ) * 160;
	const mount = smoothstep( 2200, 5200, r ) * ( 420 + 760 * ridged( x / 2600, z / 2600, 5, 11 ) );
	return Math.max( h, valley + mount );

}

export function buildTerrain( fogUniforms, applyFog ) {

	const segs = 200, rings = 84;
	const rad = ( i ) => 6 * Math.pow( 1.105, i );
	const pos = [], col = [], idx = [];
	const cGrass = new THREE.Color( '#59602f' ), cDry = new THREE.Color( '#8f7d4a' ), cForest = new THREE.Color( '#2c3a1c' );
	const cRock = new THREE.Color( '#80786c' ), cField = new THREE.Color( '#a08e52' );
	const tmp = new THREE.Color();
	for ( let i = 0; i <= rings; i ++ ) {

		const r = rad( i );
		for ( let j = 0; j < segs; j ++ ) {

			const a = ( j / segs ) * Math.PI * 2;
			const x = CENTER.x + Math.cos( a ) * r, z = CENTER.z + Math.sin( a ) * r;
			const y = terrainY( x, z );
			pos.push( x, y, z );
			// color by height and noise: fields and woods on the low ground, rock high up
			const f = fbm( x / 220, z / 220, 4, 21 );
			const g = fbm( x / 90, z / 90, 3, 9 );
			tmp.copy( cGrass ).lerp( cDry, smoothstep( 0.45, 0.62, g ) );
			tmp.lerp( cForest, smoothstep( 0.52, 0.6, f ) );
			if ( fbm( x / 140, z / 140, 2, 33 ) > 0.62 && y < - 150 ) tmp.lerp( cField, 0.7 );
			tmp.lerp( cRock, smoothstep( 300, 700, y ) * 0.8 );
			col.push( tmp.r, tmp.g, tmp.b );

		}

	}

	for ( let i = 0; i < rings; i ++ ) {

		for ( let j = 0; j < segs; j ++ ) {

			const a = i * segs + j, b = i * segs + ( ( j + 1 ) % segs );
			const c = a + segs, d = b + segs;
			idx.push( a, b, c, b, d, c );

		}

	}

	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
	g.setAttribute( 'color', new THREE.Float32BufferAttribute( col, 3 ) );
	g.setIndex( idx );
	g.computeVertexNormals();
	// steep faces read as rock
	const n = g.attributes.normal, c = g.attributes.color;
	for ( let i = 0; i < n.count; i ++ ) {

		const steep = 1 - smoothstep( 0.6, 0.85, n.getY( i ) );
		tmp.setRGB( c.getX( i ), c.getY( i ), c.getZ( i ) ).lerp( cRock, steep * 0.7 );
		c.setXYZ( i, tmp.r, tmp.g, tmp.b );

	}

	const m = new THREE.MeshLambertMaterial( { vertexColors: true } );
	applyFog( m, fogUniforms, 'terrainfog' );
	const mesh = new THREE.Mesh( g, m );
	mesh.receiveShadow = false;
	mesh.matrixAutoUpdate = false;
	mesh.name = 'terrain';
	return mesh;

}
