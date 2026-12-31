// Small helpers: seeded random numbers, easing, value noise.

export function mulberry32( seed ) {

	let a = seed >>> 0;
	return function () {

		a = ( a + 0x6D2B79F5 ) >>> 0;
		let t = a;
		t = Math.imul( t ^ ( t >>> 15 ), t | 1 );
		t ^= t + Math.imul( t ^ ( t >>> 7 ), t | 61 );
		return ( ( t ^ ( t >>> 14 ) ) >>> 0 ) / 4294967296;

	};

}

export const clamp = ( x, a, b ) => Math.min( b, Math.max( a, x ) );
export const lerp = ( a, b, t ) => a + ( b - a ) * t;
export function smoothstep( a, b, x ) {

	const t = clamp( ( x - a ) / ( b - a ), 0, 1 );
	return t * t * ( 3 - 2 * t );

}

function hash2( ix, iy, seed ) {

	let h = ( Math.imul( ix, 374761393 ) + Math.imul( iy, 668265263 ) + Math.imul( seed, 1442695041 ) ) | 0;
	h = Math.imul( h ^ ( h >>> 13 ), 1274126177 );
	h ^= h >>> 16;
	return ( h >>> 0 ) / 4294967296;

}

export function vnoise( x, y, seed = 0 ) {

	const ix = Math.floor( x ), iy = Math.floor( y );
	const fx = x - ix, fy = y - iy;
	const ux = fx * fx * ( 3 - 2 * fx ), uy = fy * fy * ( 3 - 2 * fy );
	const a = hash2( ix, iy, seed ), b = hash2( ix + 1, iy, seed );
	const c = hash2( ix, iy + 1, seed ), d = hash2( ix + 1, iy + 1, seed );
	return lerp( lerp( a, b, ux ), lerp( c, d, ux ), uy );

}

export function fbm( x, y, octaves = 5, seed = 0 ) {

	let sum = 0, amp = 0.5, freq = 1, norm = 0;
	for ( let i = 0; i < octaves; i ++ ) {

		sum += amp * vnoise( x * freq, y * freq, seed + i * 17 );
		norm += amp;
		amp *= 0.5;
		freq *= 2.03;

	}

	return sum / norm;

}

export function ridged( x, y, octaves = 5, seed = 0 ) {

	let sum = 0, amp = 0.5, freq = 1, norm = 0;
	for ( let i = 0; i < octaves; i ++ ) {

		const n = 1 - Math.abs( 2 * vnoise( x * freq, y * freq, seed + i * 31 ) - 1 );
		sum += amp * n * n;
		norm += amp;
		amp *= 0.5;
		freq *= 2.1;

	}

	return sum / norm;

}
