// Surface detail added in the shader, per material family: weathering streaks on walls, worn paths
// and dark joints in the paving, and light glowing through cloth and leaves when the sun is behind.

import * as THREE from 'three';

const NOISE = `
float sfHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float sfNoise( vec2 p ) {
	vec2 i = floor( p ), f = fract( p );
	vec2 u = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( sfHash( i ), sfHash( i + vec2( 1, 0 ) ), u.x ), mix( sfHash( i + vec2( 0, 1 ) ), sfHash( i + vec2( 1, 1 ) ), u.x ), u.y );
}
`;

const WALLS = { plasterA: 0.22, plasterB: 0.22, stoneA: 0.14, stoneB: 0.14, ashlar: 0.3, tower: 0.2, castle: 0.2 };
const GROUND = { paving: true, cobble: true, dirt: true };
const GLOW = { cloth: 2.6, leaves: 0.35, flowers: 0.35, ivy: 0.25 };

// shared per-frame light uniforms for the glow materials
export const glowUniforms = {
	uSunView: { value: new THREE.Vector3( 0, 0, - 1 ) },
	uSunCol: { value: new THREE.Color( 1, 0.8, 0.6 ) },
};

export function surfaceFor( key ) {

	if ( WALLS[ key ] !== undefined ) {

		const k = WALLS[ key ].toFixed( 3 );
		// the plaster set shows red brick where it has fallen away: grey it, then lime-wash most of it over
		const desat = key === 'plasterA' ? 0.8 : 0.0;
		const fill = key === 'plasterA' ? 0.92 : 0.0;
		return ( shader ) => {

			shader.fragmentShader = shader.fragmentShader
				.replace( '#include <common>', '#include <common>\n' + NOISE )
				.replace( '#include <map_fragment>', `#include <map_fragment>
{
	vec3 wp = vFogW;
	float lumW = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
	diffuseColor.rgb = mix( diffuseColor.rgb, vec3( lumW ) * vec3( 1.03, 1.0, 0.95 ), ${desat.toFixed( 2 )} );
	// most of the fallen-away patches show plaster again: dark brick is filled toward the plaster
	diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.6, 0.58, 0.54 ) * mix( 0.9, 1.0, lumW ), ${fill.toFixed( 2 )} * smoothstep( 0.42, 0.14, lumW ) );
	float a = sfNoise( vec2( ( wp.x + wp.z ) * 2.3, wp.y * 0.2 ) );
	float b = sfNoise( vec2( ( wp.x - wp.z ) * 7.0, wp.y * 0.55 + 4.0 ) );
	float streak = smoothstep( 0.52, 0.92, a * 0.65 + b * 0.35 );
	float mottle = sfNoise( vec2( wp.x + wp.z, wp.y ) * 0.6 );
	diffuseColor.rgb *= ( 1.0 - ${k} * streak ) * mix( 0.9, 1.06, mottle );
	// church and tower stand on the piazza: rising damp darkens their base (piazza area only)
	float churchArea = step( wp.z, - 13.4 ) * step( abs( wp.x ), 15.0 );
	diffuseColor.rgb *= 1.0 - churchArea * 0.32 * smoothstep( 2.4, 0.2, wp.y ) * mix( 0.7, 1.0, b );
}` );

		};

	}

	if ( GROUND[ key ] ) {

		return ( shader ) => {

			shader.fragmentShader = shader.fragmentShader
				.replace( '#include <common>', '#include <common>\n' + NOISE )
				.replace( '#include <map_fragment>', `#include <map_fragment>
float sfWear = 0.0;
{
	vec2 g = vFogW.xz;
	float lum = dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
	diffuseColor.rgb *= mix( 0.62, 1.05, smoothstep( 0.06, 0.3, lum ) );
	float big = sfNoise( g * 0.15 ), mid = sfNoise( g * 0.6 + 7.0 );
	diffuseColor.rgb *= mix( 0.8, 1.12, big * 0.6 + mid * 0.4 );
	// worn smooth: patches, plus the path from the lane to the church door
	vec2 a = vec2( - 6.0, 14.0 ), b = vec2( 0.0, - 12.0 );
	vec2 pa = g - a, ba = b - a;
	float d = length( pa - ba * clamp( dot( pa, ba ) / dot( ba, ba ), 0.0, 1.0 ) );
	sfWear = clamp( smoothstep( 0.58, 0.82, sfNoise( g * 0.09 + 3.0 ) * 0.7 + mid * 0.3 ) + smoothstep( 3.2, 0.6, d ) * 0.8, 0.0, 1.0 );
	diffuseColor.rgb *= 1.0 + 0.16 * sfWear;
}` )
				.replace( '#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= mix( 1.0, 0.6, sfWear );' );

		};

	}

	if ( GLOW[ key ] !== undefined ) {

		const k = GLOW[ key ].toFixed( 3 );
		return ( shader ) => {

			Object.assign( shader.uniforms, glowUniforms );
			shader.fragmentShader = shader.fragmentShader
				.replace( '#include <common>', '#include <common>\nuniform vec3 uSunView;\nuniform vec3 uSunCol;' )
				.replace( '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
	vec3 vdir = normalize( - vViewPosition );
	float bl = pow( max( dot( vdir, uSunView ), 0.0 ), 3.0 );
	totalEmissiveRadiance += diffuseColor.rgb * uSunCol * ${k} * ( 0.1 + bl );
}` );

		};

	}

	return null;

}
