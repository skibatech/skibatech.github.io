// The material library. Every textured set is a CC0 Poly Haven set in textures/ (see MANIFEST.tsv).
// "tile" is how many meters one repeat of the texture covers in the world.

import * as THREE from 'three';

export const SETS = {
	// the rustic set's stones are large: tiled smaller so they match the old-wall set's scale
	stoneA: { set: 'rustic_stone_wall', tile: 1.5, lift: 1.25 },
	stoneB: { set: 'old_stone_wall', tile: 2.6, lift: 1.25 },
	// lime-wash plaster; the plastered-stone set's albedo is very dark, so it is the rarer one and lifted hard
	plasterA: { set: 'damaged_plaster', tile: 3.0, lift: 1.12 },
	plasterB: { set: 'plastered_stone_wall', tile: 3.2, lift: 3.4 },
	ashlar: { set: 'sandstone_blocks_04', tile: 1.3, lift: 1.1 },
	tower: { set: 'medieval_blocks_02', tile: 1.7 },
	paving: { set: 'cobblestone_floor_01', tile: 1.5, ground: true, lift: 1.3 },
	cobble: { set: 'cobblestone_05', tile: 1.3, ground: true, lift: 1.3 },
	dirt: { set: 'stony_dirt_path', tile: 3.0, ground: true, lift: 1.05 },
	castle: { set: 'castle_wall_varriation', tile: 3.0, lift: 1.15 },
	roofA: { set: 'clay_roof_tiles', tile: 2.4 },
	roofB: { set: 'clay_roof_tiles_02', tile: 2.4 },
	wood: { set: 'medieval_wood', tile: 1.4 },
	door: { set: 'rough_pine_door', tile: 2.2 },
	// forged iron reads dark from the street: the rusty set lifted down
	iron: { set: 'rusty_metal', tile: 0.9, metal: true, lift: 0.62 },
};

// Untextured materials; tile is still used for the shared UV pass.
export const PLAIN = {
	glass: { tile: 1, color: '#8d979f', roughness: 0.12, metalness: 0.55, envMapIntensity: 1.5, emissive: '#120d08' },
	water: { tile: 1, color: '#1d2b2a', roughness: 0.04, metalness: 0.0, envMapIntensity: 1.5 },
	bronze: { tile: 1, color: '#8a6038', roughness: 0.38, metalness: 1.0 },
	// the glow in the foundry's furnace mouth
	ember: { tile: 1, color: '#1a0a04', roughness: 1.0, metalness: 0.0, emissive: '#ff6a24' },
	cloth: { tile: 1, color: '#ffffff', roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide },
	terracotta: { tile: 1, color: '#b8643c', roughness: 0.92, metalness: 0.0 },
	leaves: { tile: 1, localUV: true, foliage: 'leaves' },
	flowers: { tile: 1, localUV: true, foliage: 'flowers' },
	ivy: { tile: 1, localUV: true, foliage: 'ivy' },
	cord: { tile: 1, color: '#3b342c', roughness: 0.9, metalness: 0.0 },
	grime: { tile: 1, special: 'multiply' },
};

export function tileOf( key ) {

	return ( SETS[ key ] || PLAIN[ key ] ).tile;

}

export function usesLocalUV( key ) {

	return !! ( PLAIN[ key ] && PLAIN[ key ].localUV );

}

// Leaves drawn in code on a canvas (no downloaded foliage): geranium pots, small shrubs and ivy.
function foliageTexture( kind ) {

	const S = 512;
	const c = document.createElement( 'canvas' );
	c.width = c.height = S;
	const g = c.getContext( '2d' );
	let seed = kind === 'ivy' ? 7 : kind === 'flowers' ? 3 : 5;
	const rnd = () => {

		seed = ( seed * 16807 ) % 2147483647;
		return seed / 2147483647;

	};

	if ( kind === 'ivy' ) {

		// ivy climbing a wall: vines rise from the foot, fan out and thin toward a ragged top,
		// leaves along them and thickest low down, so it reads flat on the stone, not as a bush
		const greens = [ '#24361a', '#2f4520', '#3a5426', '#476330', '#2a3d1c' ];
		const leaf = ( x, y, r ) => {

			g.save();
			g.translate( x, y );
			g.rotate( rnd() * Math.PI * 2 );
			g.fillStyle = greens[ Math.floor( rnd() * greens.length ) ];
			g.beginPath();
			g.moveTo( 0, - r );
			g.quadraticCurveTo( r * 0.9, - r * 0.2, 0, r * 0.8 );
			g.quadraticCurveTo( - r * 0.9, - r * 0.2, 0, - r );
			g.fill();
			g.fillStyle = 'rgba(255,255,220,0.10)';
			g.beginPath();
			g.ellipse( - r * 0.15, - r * 0.2, r * 0.3, r * 0.15, 0, 0, Math.PI * 2 );
			g.fill();
			g.restore();

		};

		g.strokeStyle = 'rgba(52,40,26,0.9)';
		for ( let v = 0; v < 28; v ++ ) {

			let x = S * ( 0.3 + 0.4 * rnd() ), y = S;
			const top = S * ( 0.05 + 0.4 * rnd() );
			let lean = ( rnd() - 0.5 ) * 1.6;
			g.lineWidth = 2.5;
			while ( y > top ) {

				const nx = Math.min( S - 8, Math.max( 8, x + ( lean + ( rnd() - 0.5 ) * 2 ) * 9 ) ), ny = y - 12 - rnd() * 8;
				g.beginPath(); g.moveTo( x, y ); g.lineTo( nx, ny ); g.stroke();
				x = nx; y = ny;
				const dens = 3 + Math.round( 5 * ( y / S ) );
				for ( let k = 0; k < dens; k ++ ) leaf( x + ( rnd() - 0.5 ) * 34, y + ( rnd() - 0.5 ) * 20, 7 + rnd() * 8 );
				if ( rnd() < 0.08 ) lean = ( rnd() - 0.5 ) * 1.8;

			}

		}

		const tex = new THREE.CanvasTexture( c );
		tex.colorSpace = THREE.SRGBColorSpace;
		tex.anisotropy = 4;
		return tex;

	}

	const greens = kind === 'ivy' ? [ '#24361a', '#2f4520', '#3a5426', '#476330', '#2a3d1c' ] : [ '#355226', '#45662e', '#567a36', '#3d5a2a', '#6a8a3e' ];
	const count = kind === 'ivy' ? 2600 : 1300;
	for ( let i = 0; i < count; i ++ ) {

		const x = rnd() * S;
		let y = rnd() * S;
		if ( kind === 'ivy' ) {

			// denser low down, ragged top edge
			y = S - Math.pow( rnd(), 0.6 ) * S;
			if ( y < S * 0.12 * ( 1 + Math.sin( x * 0.03 ) ) ) continue;

		} else {

			// a rounded bush shape
			const dx = ( x - S / 2 ) / ( S / 2 ), dy = ( y - S * 0.62 ) / ( S * 0.5 );
			if ( dx * dx + dy * dy > 1 ) continue;

		}

		const r = kind === 'ivy' ? 7 + rnd() * 9 : 6 + rnd() * 10;
		g.save();
		g.translate( x, y );
		g.rotate( rnd() * Math.PI * 2 );
		g.fillStyle = greens[ Math.floor( rnd() * greens.length ) ];
		g.beginPath();
		g.ellipse( 0, 0, r, r * 0.55, 0, 0, Math.PI * 2 );
		g.fill();
		g.fillStyle = 'rgba(255,255,220,0.12)';
		g.beginPath();
		g.ellipse( - r * 0.2, - r * 0.12, r * 0.5, r * 0.22, 0, 0, Math.PI * 2 );
		g.fill();
		g.restore();

	}

	if ( kind === 'flowers' ) {

		const reds = [ '#c4262e', '#d8384a', '#e05a7a', '#b81f3a', '#f0eee6' ];
		for ( let k = 0; k < 26; k ++ ) {

			const cx = S * 0.18 + rnd() * S * 0.64, cy = S * 0.2 + rnd() * S * 0.5;
			const col = reds[ Math.floor( rnd() * reds.length ) ];
			for ( let i = 0; i < 16; i ++ ) {

				g.fillStyle = col;
				g.beginPath();
				g.arc( cx + ( rnd() - 0.5 ) * 26, cy + ( rnd() - 0.5 ) * 22, 3 + rnd() * 4, 0, Math.PI * 2 );
				g.fill();

			}

		}

	}

	const tex = new THREE.CanvasTexture( c );
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.anisotropy = 4;
	return tex;

}

function loadTexture( url, { srgb, maxSize, anisotropy }, manager ) {

	const tex = new THREE.Texture();
	tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
	tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
	tex.anisotropy = anisotropy;
	manager.itemStart( url );
	const img = new Image();
	img.decoding = 'async';
	img.onload = () => {

		let src = img;
		if ( maxSize && img.naturalWidth > maxSize ) {

			// Phones get a smaller copy, drawn once here, to save memory.
			const c = document.createElement( 'canvas' );
			c.width = maxSize;
			c.height = Math.round( img.naturalHeight * maxSize / img.naturalWidth );
			c.getContext( '2d' ).drawImage( img, 0, 0, c.width, c.height );
			src = c;

		}

		tex.image = src;
		tex.needsUpdate = true;
		// once on the graphics card the picture is not read again: drop it, keep only its size
		tex.onUpdate = () => {

			tex.image = { width: src.width, height: src.height };

		};
		manager.itemEnd( url );

	};

	img.onerror = () => {

		manager.itemError( url );
		manager.itemEnd( url );

	};

	img.src = url;
	return tex;

}

export function makeMaterials( quality, manager ) {

	// High loads the 2K sets, Phone the 1K copies beside them (about 10 MB instead of 119 MB). Lite
	// draws the 1K copies down to 512 as they load.
	const res = quality.name === 'high' ? '2k' : '1k';
	const opts = { maxSize: quality.texMax, anisotropy: quality.anisotropy };
	const mats = {};
	for ( const [ key, spec ] of Object.entries( SETS ) ) {

		const base = `textures/${spec.set}/${spec.set}`;
		const map = loadTexture( `${base}_diff_${res}.jpg`, { ...opts, srgb: true }, manager );
		const normalMap = loadTexture( `${base}_nor_gl_${res}.jpg`, { ...opts, srgb: false }, manager );
		const arm = loadTexture( `${base}_arm_${res}.jpg`, { ...opts, srgb: false }, manager );
		mats[ key ] = new THREE.MeshStandardMaterial( {
			map, normalMap, aoMap: arm, roughnessMap: arm, metalnessMap: arm,
			roughness: 1, metalness: spec.metal ? 1 : 0, vertexColors: true,
		} );
		if ( spec.lift ) mats[ key ].color.setRGB( spec.lift, spec.lift * ( spec.ground ? 0.93 : 0.98 ), spec.lift * ( spec.ground ? 0.8 : 0.94 ) );
		if ( spec.ground ) {

			mats[ key ].normalScale.set( 1.5, 1.5 );
			mats[ key ].userData.ground = true;

		}

	}

	for ( const [ key, spec ] of Object.entries( PLAIN ) ) {

		if ( spec.special === 'multiply' ) {

			// darkens what is under it; vertex color 1 leaves it unchanged
			mats[ key ] = new THREE.MeshBasicMaterial( {
				vertexColors: true, transparent: true, premultipliedAlpha: true, blending: THREE.MultiplyBlending,
				depthWrite: false, polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 2, fog: false, toneMapped: false,
			} );
			continue;

		}

		if ( spec.foliage ) {

			mats[ key ] = new THREE.MeshStandardMaterial( {
				map: foliageTexture( spec.foliage ), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, metalness: 0, vertexColors: true,
			} );
			continue;

		}

		mats[ key ] = new THREE.MeshStandardMaterial( {
			color: spec.color, roughness: spec.roughness, metalness: spec.metalness,
			envMapIntensity: spec.envMapIntensity ?? 1, side: spec.side ?? THREE.FrontSide, vertexColors: true,
			emissive: spec.emissive ?? '#000000',
		} );

	}

	return mats;

}
