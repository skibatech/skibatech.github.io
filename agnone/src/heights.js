// Real ground heights: a 512 by 512 grid of Int16 decimeters above sea level (data/agnone-heights.i16,
// Terrain Tiles, roughly 30 m data on a 14 m web-mercator grid). See data/agnone-heights.json.

import { unproject } from './osm.js';

export async function loadHeights( binUrl, metaUrl ) {

	const [ bin, meta ] = await Promise.all( [
		fetch( binUrl ).then( ( r ) => {

			if ( ! r.ok ) throw new Error( `heights: ${r.status}` );
			return r.arrayBuffer();

		} ),
		fetch( metaUrl ).then( ( r ) => {

			if ( ! r.ok ) throw new Error( `heights meta: ${r.status}` );
			return r.json();

		} ),
	] );
	const W = meta.width, H = meta.height;
	if ( bin.byteLength !== W * H * 2 ) throw new Error( 'heights: unexpected file size' );
	const view = new DataView( bin );
	const grid = new Float32Array( W * H );
	for ( let i = 0; i < W * H; i ++ ) grid[ i ] = view.getInt16( i * 2, true ) / 10;
	const n = Math.pow( 2, meta.zoom );
	const at = ( c, r ) => grid[ Math.min( H - 1, Math.max( 0, r ) ) * W + Math.min( W - 1, Math.max( 0, c ) ) ];
	// local meters to grid pixel (column, row), by the json's formula
	const pixel = ( x, z ) => {

		const { lat, lon } = unproject( x, z );
		const la = lat * Math.PI / 180;
		return {
			c: ( ( lon + 180 ) / 360 * n - meta.tileX0 ) * 256,
			r: ( ( 1 - Math.asinh( Math.tan( la ) ) / Math.PI ) / 2 * n - meta.tileY0 ) * 256,
		};

	};

	return {
		credit: meta.credit,
		// meters above sea level, bilinear (pixel centers at +0.5)
		raw( x, z ) {

			const p = pixel( x, z );
			const c = p.c - 0.5, r = p.r - 0.5;
			const c0 = Math.floor( c ), r0 = Math.floor( r ), fc = c - c0, fr = r - r0;
			const a = at( c0, r0 ) + ( at( c0 + 1, r0 ) - at( c0, r0 ) ) * fc;
			const b = at( c0, r0 + 1 ) + ( at( c0 + 1, r0 + 1 ) - at( c0, r0 + 1 ) ) * fc;
			return a + ( b - a ) * fr;

		},
		// meters from (x, z) to the nearest grid edge, negative outside the grid
		edge( x, z ) {

			const p = pixel( x, z );
			return Math.min( p.c, p.r, W - p.c, H - p.r ) * meta.metersPerPixel;

		},
	};

}
