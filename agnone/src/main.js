// Agnone, 1800s: first slice. One piazza and one steep lane at golden hour.
// LAYOUT GUESSED: see layout.js.

import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { VignetteShader } from 'three/addons/shaders/VignetteShader.js';

// Film grade in linear light: cool shadows, warm highlights, a touch more color.
const GradeShader = {
	uniforms: { tDiffuse: { value: null } },
	vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
	fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
void main() {
	vec4 c = texture2D( tDiffuse, vUv );
	float l = dot( c.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
	float t = smoothstep( 0.015, 0.8, l );
	c.rgb *= mix( vec3( 0.9, 0.97, 1.1 ), vec3( 1.07, 1.0, 0.88 ), t );
	c.rgb = max( mix( vec3( l ), c.rgb, 1.1 ), 0.0 );
	gl_FragColor = c;
}`,
};

import { makeMaterials } from './materials.js';
import { makeFogUniforms, applyFog } from './fog.js';
import { surfaceFor, glowUniforms } from './surface.js';
import { buildClouds, Smoke } from './sky.js';
import { buildTown, SPOTS } from './town.js';
import { buildTerrain } from './terrain.js';
import { Walker } from './controls.js';
import { groundY, walkable, streetAt, STREET, LAYOUT_GUESSED, setPlan } from './layout.js';
import { loadPlan } from './osm.js';
import { buildOsmTown, heightAt, setHeights, realHeight, YEAR } from './osmtown.js';
import { loadHeights } from './heights.js';
import { setTerrainNear } from './terrain.js';

// ---- quality ----
const params = new URLSearchParams( location.search );
const touch = matchMedia( '(pointer: coarse)' ).matches || params.has( 'phone' );
let saved = null;
try {

	saved = localStorage.getItem( 'agnone.quality' );

} catch ( e ) { /* private mode: no saved choice */ }

// only the known settings count: anything else saved falls back to the default
const QNAMES = [ 'high', 'low' ];
if ( ! QNAMES.includes( saved ) ) saved = null;
const qName = QNAMES.includes( params.get( 'q' ) ) ? params.get( 'q' ) : ( saved || ( touch ? 'low' : 'high' ) );
const QUALITY = {
	high: { name: 'high', pixelRatio: Math.min( devicePixelRatio, 1.5 ) * 0.8, texMax: 0, anisotropy: 8, shadowSize: 2048, shadowSpan: 46, aa: 'smaa', bloomScale: 0.5 },
	low: { name: 'low', pixelRatio: Math.min( devicePixelRatio, 2 ) * 0.75, texMax: 1024, anisotropy: 4, shadowSize: 1024, shadowSpan: 34, aa: 'fxaa', bloomScale: 0.5 },
}[ qName ];
const SHOT = params.get( 'shot' ); // headless screenshot mode: a fixed camera, no interface

// ---- renderer, scene, camera ----
// three.js needs WebGL 2: without it, say so plainly and stop here
if ( ! document.createElement( 'canvas' ).getContext( 'webgl2' ) ) {

	document.getElementById( 'nogl' ).hidden = false;
	document.getElementById( 'loading' ).style.display = 'none';
	throw new Error( 'WebGL 2 is not available' );

}

const canvas = document.getElementById( 'c' );
const renderer = new THREE.WebGLRenderer( { canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: !! SHOT } );
renderer.setPixelRatio( QUALITY.pixelRatio );
renderer.setSize( innerWidth, innerHeight );
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
const anisotropy = Math.min( QUALITY.anisotropy, renderer.capabilities.getMaxAnisotropy() );

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera( touch ? 72 : 66, innerWidth / innerHeight, 0.1, 14000 );

// ---- loading ----
const manager = new THREE.LoadingManager();
const bar = document.querySelector( '#loading .bar i' );
const pct = document.querySelector( '#loading .pct' );
manager.onProgress = ( url, done, total ) => {

	const f = done / total;
	bar.style.width = `${Math.round( f * 100 )}%`;
	pct.textContent = `Loading ${Math.round( f * 100 )}%`;

};

manager.onError = ( url ) => console.warn( 'Could not load', url );

const materials = makeMaterials( { ...QUALITY, anisotropy }, manager );
let hdr = null;
new HDRLoader( manager ).setDataType( THREE.FloatType ).load( 'textures/belfast_sunset_puresky/belfast_sunset_puresky_2k.hdr', ( t ) => {

	hdr = t;

} );

// The real plan (OpenStreetMap) is the default. ?scene=slice shows the first generic slice.
const SCENE = new URLSearchParams( location.search ).get( 'scene' ) === 'slice' ? 'slice' : 'osm';
let plan = null, heights = null;
if ( SCENE === 'osm' ) {

	manager.itemStart( 'plan' );
	loadPlan( 'data/agnone-oldtown-osm.json' ).then( ( p ) => {

		plan = p;
		manager.itemEnd( 'plan' );

	}, ( e ) => {

		console.warn( e );
		manager.itemError( 'plan' );
		manager.itemEnd( 'plan' );

	} );
	// real ground heights: without them the walk still runs on the guessed ridge
	manager.itemStart( 'heights' );
	loadHeights( 'data/agnone-heights.i16', 'data/agnone-heights.json' ).then( ( h ) => {

		heights = h;
		manager.itemEnd( 'heights' );

	}, ( e ) => {

		console.warn( e );
		manager.itemEnd( 'heights' );

	} );

}

manager.onLoad = () => start();

// The HDRI's sun sits only 2 degrees up, below the mountains, so the sky is turned and tilted to put
// the sun low over the lane, 10 degrees up. Light and sky then agree.
function findSun( tex ) {

	const { data, width, height } = tex.image;
	let best = - 1, bi = 0;
	for ( let i = 0; i < width * height; i ++ ) {

		const l = 0.2126 * data[ i * 4 ] + 0.7152 * data[ i * 4 + 1 ] + 0.0722 * data[ i * 4 + 2 ];
		if ( l > best ) {

			best = l; bi = i;

		}

	}

	const x = bi % width, y = Math.floor( bi / width );
	const el = ( 0.5 - ( y + 0.5 ) / height ) * Math.PI;
	const az = ( ( x + 0.5 ) / width - 0.5 ) * Math.PI * 2;
	const dir = new THREE.Vector3( Math.cos( el ) * Math.cos( az ), Math.sin( el ), Math.cos( el ) * Math.sin( az ) );
	// average horizon color, away from the sun, for the haze
	const row = Math.floor( height / 2 ) - 6;
	const haze = new THREE.Color( 0, 0, 0 );
	let n = 0;
	for ( let xx = 0; xx < width; xx += 4 ) {

		const dx = Math.abs( ( ( xx - x + width * 1.5 ) % width ) - width / 2 );
		if ( dx < width * 0.3 ) continue;
		const i = ( row * width + xx ) * 4;
		haze.r += data[ i ]; haze.g += data[ i + 1 ]; haze.b += data[ i + 2 ]; n ++;

	}

	haze.multiplyScalar( 1 / n );
	const si = bi * 4;
	const sun = new THREE.Color( data[ si ], data[ si + 1 ], data[ si + 2 ] );
	return { dir, haze, sun };

}

function start() {

	if ( ! hdr ) {

		pct.textContent = 'The sky image did not load. Reload the page to try again.';
		return;

	}

	// ---- sky, sun and light ----
	const found = findSun( hdr );
	const lane = streetAt( 60 );
	// osm: low sun in the west-south-west, down the corso toward the square (guessed hour)
	const laneDir = SCENE === 'osm' ? new THREE.Vector3( - 0.9, 0, 0.44 ).normalize() : new THREE.Vector3( lane.x - - 6, 0, lane.z - 14 ).normalize();
	// slice: swung off the lane axis so the sun rakes across the church front and throws long shadows over the piazza
	const az = THREE.MathUtils.degToRad( params.has( 'sunaz' ) ? Number( params.get( 'sunaz' ) ) : ( SCENE === 'osm' ? 0 : 62 ) );
	laneDir.applyAxisAngle( new THREE.Vector3( 0, 1, 0 ), az );
	const el = THREE.MathUtils.degToRad( Number( params.get( 'sunel' ) ) || 10 );
	const sunDir = new THREE.Vector3( laneDir.x * Math.cos( el ), Math.sin( el ), laneDir.z * Math.cos( el ) ).normalize();
	const q = new THREE.Quaternion().setFromUnitVectors( found.dir.clone().normalize(), sunDir );
	const rot = new THREE.Euler().setFromQuaternion( q );
	// Read as 32-bit float for findSun above, drawn as half float, which every phone can filter.
	const toHalf = ( src ) => {

		const half = new Uint16Array( src.length );
		for ( let i = 0; i < src.length; i ++ ) half[ i ] = THREE.DataUtils.toHalfFloat( Math.min( src[ i ], 65000 ) );
		return half;

	};

	// grade the sky: warmer near the horizon, deeper overhead
	{

		const { data: d, width: w, height: h } = hdr.image;
		for ( let y = 0; y < h; y ++ ) {

			const elv = ( 0.5 - ( y + 0.5 ) / h ) * Math.PI;
			if ( elv < - 0.05 ) continue;
			const warm = Math.exp( - Math.max( elv, 0 ) / 0.22 );
			const deep = THREE.MathUtils.smoothstep( elv, 0.2, 1.2 );
			const kr = ( 1 + 0.2 * warm ) * ( 1 - 0.38 * deep ), kg = ( 1 + 0.03 * warm ) * ( 1 - 0.25 * deep ), kb = ( 1 - 0.2 * warm ) * ( 1 - 0.06 * deep );
			for ( let x = 0; x < w; x ++ ) {

				const i = ( y * w + x ) * 4;
				d[ i ] *= kr; d[ i + 1 ] *= kg; d[ i + 2 ] *= kb;

			}

		}

	}

	const sky = new THREE.DataTexture( toHalf( hdr.image.data ), hdr.image.width, hdr.image.height, THREE.RGBAFormat, THREE.HalfFloatType );
	sky.mapping = THREE.EquirectangularReflectionMapping;
	sky.flipY = hdr.flipY;
	sky.colorSpace = hdr.colorSpace;
	sky.minFilter = sky.magFilter = THREE.LinearFilter;
	sky.generateMipmaps = false;
	sky.needsUpdate = true;
	scene.background = sky;
	scene.backgroundRotation.copy( rot );
	scene.backgroundIntensity = 1.0;
	// The sky's sun is clamped out of the light that fills the shadows; the directional light is the
	// sun instead, so shadows stay dark and crisp.
	const { data, width, height } = hdr.image;
	const envData = new Float32Array( data );
	const CAP = 1.6;
	for ( let i = 0; i < envData.length; i += 4 ) {

		const l = 0.2126 * envData[ i ] + 0.7152 * envData[ i + 1 ] + 0.0722 * envData[ i + 2 ];
		if ( l > CAP ) {

			const k = CAP / l;
			envData[ i ] *= k; envData[ i + 1 ] *= k; envData[ i + 2 ] *= k;

		}

	}

	const envTex = new THREE.DataTexture( toHalf( envData ), width, height, THREE.RGBAFormat, THREE.HalfFloatType );
	envTex.mapping = THREE.EquirectangularReflectionMapping;
	envTex.flipY = hdr.flipY;
	envTex.colorSpace = hdr.colorSpace;
	envTex.minFilter = envTex.magFilter = THREE.LinearFilter;
	envTex.generateMipmaps = false;
	envTex.needsUpdate = true;
	const pmrem = new THREE.PMREMGenerator( renderer );
	scene.environment = pmrem.fromEquirectangular( envTex ).texture;
	envTex.dispose();
	scene.environmentRotation.copy( rot );
	scene.environmentIntensity = 1.3;
	pmrem.dispose();

	const sunColor = new THREE.Color( '#ffbf80' );
	const sun = new THREE.DirectionalLight( sunColor, 3.4 );
	sun.castShadow = ! params.has( 'noshadow' );
	sun.shadow.mapSize.set( QUALITY.shadowSize, QUALITY.shadowSize );
	const S = QUALITY.shadowSpan;
	Object.assign( sun.shadow.camera, { left: - S, right: S, top: S, bottom: - S, near: 1, far: 700 } );
	sun.shadow.camera.updateProjectionMatrix();
	sun.shadow.bias = - 0.0004;
	sun.shadow.normalBias = 0.045;
	sun.shadow.radius = 3;
	scene.add( sun, sun.target );
	// warm light bounced off sunlit stone into the shade, so walls in shadow stay warm, not black
	scene.add( new THREE.HemisphereLight( '#b4bccb', '#d29a66', 1.5 ) );

	// ---- fog ----
	const townFog = makeFogUniforms( { d0: 0.0009, d1: 0.008, y0: - 13, h: 5, max: 0.8 } );
	const farFog = makeFogUniforms( { d0: 1 / 13000, d1: 0.0002, y0: - 330, h: 70, max: 0.82 } );
	const hazeColor = found.haze.clone().multiplyScalar( 1.15 );
	const sunHaze = found.sun.clone().multiplyScalar( 0.009 );
	for ( const f of [ townFog, farFog ] ) {

		f.uFogColor.value.copy( hazeColor );
		f.uFogSunColor.value.copy( sunHaze );
		f.uFogSunDir.value.copy( sunDir );

	}

	farFog.uFogSunColor.value.multiplyScalar( 0.45 );

	for ( const [ k, m ] of Object.entries( materials ) ) if ( k !== 'grime' ) applyFog( m, townFog, 'townfog-' + k, surfaceFor( k ) );
	// far copies of the textured materials: colour map only, no normal or packed maps and no wall
	// shader extras, for tiles past 75 m where the detail no longer shows (frame rate)
	const farMats = {};
	for ( const [ k, m ] of Object.entries( materials ) ) {

		if ( ! m.normalMap ) continue;
		const f = m.clone();
		f.normalMap = null; f.aoMap = null; f.roughnessMap = null; f.metalnessMap = null;
		f.roughness = 0.88; f.metalness = 0;
		applyFog( f, townFog, 'townfar-' + k );
		farMats[ k ] = f;

	}

	glowUniforms.uSunCol.value.copy( sunColor ).multiplyScalar( 3.4 * 0.35 );

	// ---- the world ----
	let town, osm = null;
	if ( SCENE === 'osm' ) {

		if ( ! plan ) {

			pct.textContent = 'The town map did not load. Reload the page to try again.';
			return;

		}

		setHeights( heights );
		osm = buildOsmTown( materials, plan );
		setPlan( osm );
		if ( heights ) {

			// the town's own ground near the walk, the real hills beyond, fading to the generic far
			// relief at the edge of the 7 km grid
			setTerrainNear( ( x, z ) => ( osm.routeDist( x, z ) < 260 ? heightAt( x, z ) : realHeight( x, z ) ) - 1.2, { x: 140, z: - 40 }, ( x, z ) => heights.edge( x, z ) );

		} else {

			setTerrainNear( ( x, z ) => heightAt( x, z ) - 1.2 - Math.max( 0, osm.routeDist( x, z ) - 260 ) * 0.4, { x: 140, z: - 40 } );

		}

		town = osm.group;

	} else {

		town = buildTown( materials );

	}

	scene.add( town );
	scene.add( buildTerrain( farFog, applyFog ) );
	scene.add( buildClouds( QUALITY.name === 'low' ) );
	// smoke from the chimney nearest the west side of the piazza
	let smoke = null;
	if ( SPOTS.chimney.length ) {

		let c = SPOTS.chimney.reduce( ( a, b ) => ( Math.hypot( b.x + 26, b.z ) < Math.hypot( a.x + 26, a.z ) ? b : a ) );
		if ( osm ) {

			// in the OSM town: a chimney in front of the piazza view, so its smoke is in the frame
			const q = osm.square, cx = q.x + 18, cz = q.z - 4, dx = - 38 / Math.hypot( 38, 6 ), dz = 6 / Math.hypot( 38, 6 );
			let best = Infinity;
			for ( const s of SPOTS.chimney ) {

				const vx = s.x - cx, vz = s.z - cz, along = vx * dx + vz * dz, side = Math.abs( vx * dz - vz * dx );
				if ( along < 25 || along > 110 || side > along * 0.3 ) continue;
				const score = side / along + along / 400;
				if ( score < best ) {

					best = score; c = s;

				}

			}

		}
		smoke = new Smoke( c );
		scene.add( smoke.group );

	}

	// ---- post: bloom, antialiasing, vignette, tone mapping last ----
	const composer = new EffectComposer( renderer );
	composer.setPixelRatio( QUALITY.pixelRatio );
	composer.setSize( innerWidth, innerHeight );
	composer.addPass( new RenderPass( scene, camera ) );
	const bloom = new UnrealBloomPass( new THREE.Vector2( innerWidth * QUALITY.bloomScale, innerHeight * QUALITY.bloomScale ), 0.22, 0.5, 3.0 );
	composer.addPass( bloom );
	if ( QUALITY.aa === 'smaa' ) composer.addPass( new SMAAPass() );
	composer.addPass( new ShaderPass( GradeShader ) );
	const vignette = new ShaderPass( VignetteShader );
	vignette.uniforms.offset.value = 1.05;
	vignette.uniforms.darkness.value = 1.15;
	composer.addPass( vignette );
	composer.addPass( new OutputPass() );
	if ( QUALITY.aa === 'fxaa' ) composer.addPass( new FXAAPass() );

	// ---- walking ----
	const walkStart = osm ? { x: osm.gate.x + 34, z: osm.gate.z - 19 } : { x: 3.5, z: 10.5 };
	const walker = new Walker( camera, canvas, { groundY, walkable, start: walkStart, yaw: osm ? Math.atan2( 34, - 19 ) : 0.12, pitch: 0.06 } );

	// ---- shadow box follows the walker, snapped to texels so edges do not crawl ----
	const lz = sunDir.clone(), lx = new THREE.Vector3().crossVectors( new THREE.Vector3( 0, 1, 0 ), lz ).normalize();
	const ly = new THREE.Vector3().crossVectors( lz, lx );
	const texel = ( 2 * S ) / QUALITY.shadowSize;
	const fwd = new THREE.Vector3(), center = new THREE.Vector3();
	function placeShadow() {

		camera.getWorldDirection( fwd );
		fwd.y = 0;
		if ( fwd.lengthSq() > 0 ) fwd.normalize();
		center.copy( camera.position ).addScaledVector( fwd, S * 0.45 );
		const cx = Math.round( center.dot( lx ) / texel ) * texel, cy = Math.round( center.dot( ly ) / texel ) * texel, cz = center.dot( lz );
		sun.target.position.set( 0, 0, 0 ).addScaledVector( lx, cx ).addScaledVector( ly, cy ).addScaledVector( lz, cz );
		sun.position.copy( sun.target.position ).addScaledVector( sunDir, 330 );
		sun.target.updateMatrixWorld();

	}

	// ---- interface ----
	const qb = document.getElementById( 'quality' );
	qb.textContent = `Quality: ${QUALITY.name === 'high' ? 'High' : 'Phone'}`;
	qb.addEventListener( 'click', ( e ) => {

		e.stopPropagation();
		const next = QUALITY.name === 'high' ? 'low' : 'high';
		try {

			localStorage.setItem( 'agnone.quality', next );

		} catch ( err ) { /* not saved */ }

		const u = new URL( location.href );
		u.searchParams.set( 'q', next );
		location.replace( u.toString() );

	} );
	const guessed = document.getElementById( 'guessed' );
	if ( osm ) {

		// ODbL: the attribution stays on screen, and the full notes are one key or tap away
		guessed.textContent = heights ? `© OpenStreetMap contributors · heights: Terrain Tiles · about ${YEAR} · houses guessed` : `© OpenStreetMap contributors · about ${YEAR} · heights and houses guessed`;
		guessed.hidden = false;
		const card = document.getElementById( 'mapcard' ), btn = document.getElementById( 'mapbtn' );
		btn.hidden = false;
		const toggle = () => {

			card.hidden = ! card.hidden;
			if ( ! card.hidden && document.pointerLockElement ) document.exitPointerLock();

		};

		btn.addEventListener( 'click', ( e ) => {

			e.stopPropagation();
			toggle();

		} );
		card.addEventListener( 'click', () => {

			card.hidden = true;

		} );
		addEventListener( 'keydown', ( e ) => {

			if ( e.code === 'KeyM' ) toggle();

		} );
		if ( params.get( 'card' ) === '1' ) {

			card.hidden = false;
			card.classList.add( 'force' );

		}

	} else {

		guessed.hidden = ! LAYOUT_GUESSED;

	}
	const intro = document.getElementById( 'intro' );
	if ( osm ) intro.querySelector( '.sub' ).textContent = 'through Porta Maggiore to Piazza Plebiscito';
	document.getElementById( 'loading' ).classList.add( 'done' );
	const begin = () => {

		intro.hidden = true;
		walker.enabled = true;
		if ( ! touch ) walker.lock.lock();

	};

	if ( ! SHOT ) {

		intro.hidden = false;
		intro.querySelector( touch ? '.pc' : '.phone' ).hidden = true;
		intro.addEventListener( 'click', begin );
		intro.addEventListener( 'touchend', ( e ) => {

			e.preventDefault();
			begin();

		} );
		canvas.addEventListener( 'click', () => {

			if ( walker.enabled && ! touch && ! walker.lock.isLocked ) walker.lock.lock();

		} );

	} else {

		document.body.classList.add( 'shot' );
		document.getElementById( 'loading' ).style.display = 'none';

	}

	addEventListener( 'resize', () => {

		camera.aspect = innerWidth / innerHeight;
		camera.updateProjectionMatrix();
		renderer.setSize( innerWidth, innerHeight );
		composer.setSize( innerWidth, innerHeight );
		bloom.resolution.set( innerWidth * QUALITY.bloomScale, innerHeight * QUALITY.bloomScale );

	} );

	// ---- fixed cameras for screenshots and the Marble reference renders ----
	const SHOTS = {
		piazza: { p: [ 5.5, 1.65, 11.5 ], t: [ - 0.5, 6.5, - 14 ] },
		tower: { p: [ - 12, 1.65, 9 ], t: [ 10, 12, - 16 ] },
		lane: { s: 7, look: 30, up: 0.02 },
		laneup: { s: 52, look: 30, up: 0.1, back: true },
		lookout: { end: 2.0 },
	};
	// osm cameras, placed from the plan: [camera x, z, eye height above ground], [target x, y above ground, z]
	if ( osm ) {

		const at = ( x, z, h ) => [ x, heightAt( x, z ) + h, z ];
		// San Marco straight on, aimed up and partway toward its tower so front and tower both show
		const marcoShot = ( f ) => {

			const v = osm.viewOf( f, 26 );
			const k = f.tower ? 0.5 : 0;
			const tx = f.mx + ( ( f.tower ? f.tower.x : f.mx ) - f.mx ) * k, tz = f.mz + ( ( f.tower ? f.tower.z : f.mz ) - f.mz ) * k;
			// a gentle upward look, about 20 degrees, so front and tower both fit
			const d = Math.hypot( tx - v.x, tz - v.z );
			return { p: at( v.x, v.z, 1.65 ), t: [ tx, heightAt( v.x, v.z ) + 1.65 + d * 0.36, tz ] };

		};
		const g = osm.gate, e = osm.emidioFront, m = osm.marcoFront, q = osm.square;
		Object.assign( SHOTS, {
			gate: { p: at( g.x + 30, g.z - 17, 1.65 ), t: at( g.x, g.z, 5 ) },
			top: { p: at( g.x + 0.01, g.z + 30, 140 ), t: at( g.x, g.z + 30, 0 ) },
			corso: { p: at( 132, - 37, 1.65 ), t: at( 40, - 8, 3 ) },
			emidio: e ? { p: at( osm.viewOf( e, 30 ).x, osm.viewOf( e, 30 ).z, 1.65 ), t: at( e.mx, e.mz, 4.2 ) } : null,
			piazza: { p: at( q.x + 18, q.z - 4, 1.65 ), t: at( q.x - 20, q.z + 2, 3 ) },
			marco: m ? marcoShot( m ) : null,
		} );
		// checking shots: ?shot=cam&cam=x,z,heading,pitch (degrees; heading 0 looks along -z, 90 along -x)
		const cv = ( params.get( 'cam' ) || '' ).split( ',' ).map( Number );
		if ( cv.length >= 4 && cv.every( Number.isFinite ) ) {

			const [ x, z, hd, pd ] = cv, h = THREE.MathUtils.degToRad( hd ), pt = THREE.MathUtils.degToRad( pd );
			const y = heightAt( x, z ) + 1.65;
			SHOTS.cam = { p: [ x, y, z ], t: [ x - Math.sin( h ) * Math.cos( pt ) * 50, y + Math.sin( pt ) * 50, z - Math.cos( h ) * Math.cos( pt ) * 50 ] };

		}

	}

	if ( SHOT && SHOTS[ SHOT ] ) {

		const c = SHOTS[ SHOT ];
		if ( c.p ) {

			camera.position.set( ...c.p );
			camera.lookAt( ...c.t );

		} else if ( c.end ) {

			const a = streetAt( STREET.length - c.end - 3 );
			camera.position.set( a.x, a.y + 1.65, a.z );
			camera.lookAt( a.x + a.tx * 100, a.y - 6, a.z + a.tz * 100 );

		} else {

			const a = streetAt( c.s ), b = streetAt( c.look );
			camera.position.set( a.x, a.y + 1.65, a.z );
			camera.lookAt( b.x, a.y + 1.65 + ( b.y - a.y ) * 0.6 + c.up * 20, b.z );

		}

	}

	// ---- loop ----
	const look = new THREE.Vector3();
	const BASE_EXPOSURE = renderer.toneMappingExposure;
	const timer = new THREE.Timer();
	timer.connect( document );
	const fpsEl = document.getElementById( 'fps' );
	// the scene and sun are still: redraw the shadow map only when its frame moved or casters changed
	const shadowAt = new THREE.Vector3( Infinity, 0, 0 );
	if ( osm ) renderer.shadowMap.autoUpdate = false;
	function syncShadow() {

		if ( ! osm ) return;
		const culled = osm.cull( camera.position, farMats );
		if ( culled || ! shadowAt.equals( sun.target.position ) ) {

			renderer.shadowMap.needsUpdate = true;
			shadowAt.copy( sun.target.position );

		}

	}

	let frames = 0, acc = 0, total = 0;
	window.__agnone = { fps: 0, frames: 0 };
	if ( params.has( 'debug' ) ) Object.assign( window.__agnone, { scene, renderer, sun, camera, osm, render: () => {

		placeShadow();
		syncShadow();
		glowUniforms.uSunView.value.copy( sunDir ).transformDirection( camera.matrixWorldInverse );
		composer.render( 0.016 );

	} } );
	function frame() {

		timer.update();
		const dt = timer.getDelta();
		if ( ! SHOT ) walker.update( dt );
		placeShadow();
		syncShadow();

		// eye adaptation: looking into the low sun stops the picture down, like a camera would
		camera.getWorldDirection( look );
		const into = THREE.MathUtils.smoothstep( look.dot( sunDir ), 0.25, 0.97 );
		const target = BASE_EXPOSURE * ( 1 - 0.5 * into );
		renderer.toneMappingExposure += ( target - renderer.toneMappingExposure ) * ( SHOT ? 1 : 1 - Math.exp( - dt * 2.5 ) );
		glowUniforms.uSunView.value.copy( sunDir ).transformDirection( camera.matrixWorldInverse );
		if ( smoke ) smoke.update( SHOT ? 14 : timer.getElapsed() );
		composer.render( dt );
		frames ++; acc += dt; total ++;
		if ( acc >= 1 ) {

			const fps = frames / acc;
			fpsEl.textContent = `${fps.toFixed( 0 )} fps`;
			window.__agnone.fps = fps;
			frames = 0; acc = 0;

		}

		window.__agnone.frames = total;
		if ( SHOT && total === 20 ) document.title = 'READY';
		requestAnimationFrame( frame );

	}

	renderer.compile( scene, camera );
	frame();

}
