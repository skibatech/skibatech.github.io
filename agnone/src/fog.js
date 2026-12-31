// Height fog with sun glow, shared by every lit material. Distance haze everywhere, thicker low down,
// so the lane fills with golden mist as it falls toward the valley.

import * as THREE from 'three';

export function makeFogUniforms( params ) {

	return {
		uFogColor: { value: new THREE.Color() },
		uFogSunColor: { value: new THREE.Color() },
		uFogSunDir: { value: new THREE.Vector3( 0, 0.2, 1 ).normalize() },
		uFogD0: { value: params.d0 },
		uFogD1: { value: params.d1 },
		uFogY0: { value: params.y0 },
		uFogH: { value: params.h },
		uFogMax: { value: params.max },
	};

}

export function applyFog( material, uniforms, key, extra = null ) {

	material.onBeforeCompile = ( shader ) => {

		Object.assign( shader.uniforms, uniforms );
		if ( extra ) extra( shader );
		shader.vertexShader = shader.vertexShader
			.replace( '#include <common>', '#include <common>\nvarying vec3 vFogW;' )
			.replace( '#include <project_vertex>', '#include <project_vertex>\nvFogW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;' );
		shader.fragmentShader = shader.fragmentShader
			.replace( '#include <common>', `#include <common>
varying vec3 vFogW;
uniform vec3 uFogColor;
uniform vec3 uFogSunColor;
uniform vec3 uFogSunDir;
uniform float uFogD0;
uniform float uFogD1;
uniform float uFogY0;
uniform float uFogH;
uniform float uFogMax;` )
			.replace( '#include <fog_fragment>', `{
	vec3 toP = vFogW - cameraPosition;
	float dist = length( toP );
	vec3 vd = toP / max( dist, 1e-4 );
	float ec = exp( clamp( - ( cameraPosition.y - uFogY0 ) / uFogH, - 30.0, 5.0 ) );
	float ep = exp( clamp( - ( vFogW.y - uFogY0 ) / uFogH, - 30.0, 5.0 ) );
	float dh = vFogW.y - cameraPosition.y;
	float avg = abs( dh ) > 0.05 ? uFogH * ( ec - ep ) / dh : ec;
	float amt = 1.0 - exp( - dist * ( uFogD0 + uFogD1 * max( avg, 0.0 ) ) );
	float sunA = pow( max( dot( vd, uFogSunDir ), 0.0 ), 7.0 );
	vec3 fc = uFogColor + uFogSunColor * sunA;
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fc, clamp( amt, 0.0, uFogMax ) );
}` );

	};

	material.customProgramCacheKey = () => key;
	material.fog = false;

}
