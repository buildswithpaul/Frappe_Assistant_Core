<template>
	<p class="wizard-error" role="alert" data-test="error">
		<svg viewBox="0 0 14 14" class="wizard-error__glyph" aria-hidden="true">
			<path d="M7 2 13 12.4H1zM7 6v2.5M7 10.3v.1" />
		</svg>
		<span><slot /></span>
	</p>
</template>

<style scoped>
.wizard-error {
	display: flex;
	align-items: flex-start;
	gap: 0.5rem;
	margin: 0;
	padding: 0.625rem 0.75rem;
	border-radius: var(--ql-radius-md);
	border-left: 3px solid var(--ql-danger);
	background: color-mix(in srgb, var(--ql-danger) 8%, transparent);
	font-size: 0.8125rem;
	line-height: 1.5;
	text-wrap: pretty;
	color: var(--ql-text);
}

.wizard-error__glyph {
	flex: none;
	width: 0.875rem;
	height: 0.875rem;
	margin-top: 0.1875rem;
	fill: none;
	stroke: var(--ql-danger);
	stroke-width: 1.4;
	stroke-linecap: round;
	stroke-linejoin: round;
}
</style>
