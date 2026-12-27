/**
 * Guards one kind of request against late replies. Call it as each request starts; the function it
 * returns says whether no newer one has started since.
 */
export function latestOnly() {
	let latest = 0;
	return () => {
		const mine = ++latest;
		return () => mine === latest;
	};
}
