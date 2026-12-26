import { useId } from 'react';

export default function DocumentBranchStory({ compact = false }) {
	const gridId = `varient-story-grid-${useId().replace(/:/g, '')}`;
	if (compact) {
		return (
			<div className="document-branch-story is-compact" aria-hidden="true">
				<svg viewBox="0 0 1000 220" role="presentation" focusable="false" preserveAspectRatio="xMidYMid meet">
					<g className="story-connectors">
						<path d="M 174 110 H 212" className="story-connector" />
						<path d="M 240 110 H 274 V 61 H 320" className="story-connector" />
						<path d="M 240 110 H 274 V 159 H 320" className="story-connector" />
						<path d="M 510 61 H 557 V 110 H 586" className="story-connector" />
						<path d="M 510 159 H 557 V 110 H 586" className="story-connector" />
						<path d="M 614 110 H 738" className="story-connector" />
					</g>
					<g className="story-page story-page-start">
						<rect x="52" y="66" width="134" height="98" className="story-page-shadow" />
						<rect x="42" y="56" width="134" height="98" className="story-paper story-paper-base" />
						<path d="M 58 78 H 158 M 58 95 H 147 M 58 112 H 158 M 58 129 H 136" className="story-copy-line story-copy-line-compact" />
					</g>
					<g className="story-page story-page-a">
						<rect x="330" y="18" width="190" height="88" className="story-page-shadow" />
						<rect x="320" y="8" width="190" height="88" className="story-paper story-paper-a" />
						<path d="M 338 31 H 488 M 338 48 H 466" className="story-copy-line story-copy-line-compact" />
						<path d="M 338 69 H 488 M 338 85 H 472" className="story-copy-line story-copy-line-compact story-copy-a" />
					</g>
					<g className="story-page story-page-b">
						<rect x="330" y="116" width="190" height="88" className="story-page-shadow" />
						<rect x="320" y="106" width="190" height="88" className="story-paper story-paper-b" />
						<path d="M 338 129 H 488 M 338 146 H 466" className="story-copy-line story-copy-line-compact" />
						<path d="M 338 167 H 488 M 338 183 H 472" className="story-copy-line story-copy-line-compact story-copy-b" />
					</g>
					<g className="story-page story-page-result">
						<rect x="750" y="42" width="220" height="138" className="story-page-shadow" />
						<rect x="738" y="30" width="220" height="138" className="story-paper story-paper-base" />
						<path d="M 758 50 H 928 M 758 66 H 907" className="story-copy-line story-copy-line-compact" />
						<path d="M 758 91 H 928 M 758 106 H 907" className="story-copy-line story-copy-line-compact story-copy-a" />
						<path d="M 758 130 H 928 M 758 145 H 907" className="story-copy-line story-copy-line-compact story-copy-b" />
					</g>
					<g className="story-commit-nodes">
						<rect x="212" y="96" width="28" height="28" className="story-node" />
						<rect x="586" y="96" width="28" height="28" className="story-node" />
					</g>
				</svg>
			</div>
		);
	}
	return (
		<div className="document-branch-story" aria-hidden="true">
			<svg viewBox="0 0 900 900" role="presentation" focusable="false" preserveAspectRatio="xMidYMid meet">
				<defs>
					<pattern id={gridId} width="40" height="40" patternUnits="userSpaceOnUse">
						<path d="M 40 0 H 0 V 40" className="story-grid-line" />
					</pattern>
				</defs>
				<rect width="900" height="900" className="story-violet-field" />
				<rect width="900" height="900" fill={`url(#${gridId})`} />

				<g className="story-connectors">
					<path d="M 245 445 H 285" className="story-connector story-draw story-first-edge" />
					<path d="M 285 445 H 302 V 274 H 300" className="story-connector story-draw story-split-edge" />
					<path d="M 285 445 H 302 V 627 H 300" className="story-connector story-draw story-split-edge" />
					<path d="M 545 261 H 578 V 435 H 600" className="story-connector story-draw story-join-edge" />
					<path d="M 545 639 H 578 V 435" className="story-connector story-draw story-join-edge" />
				</g>

				<g className="story-page story-page-start">
					<rect x="57" y="332" width="200" height="250" className="story-page-shadow" />
					<rect x="45" y="320" width="200" height="250" className="story-paper story-paper-base" />
					<path d="M 72 368 H 213 M 72 398 H 195 M 72 428 H 213 M 72 458 H 180 M 72 488 H 202" className="story-copy-line" />
				</g>

				<g className="story-page story-page-a">
					<g transform="rotate(-3 422.5 267.5)">
						<rect x="302" y="162" width="245" height="245" className="story-page-shadow" />
						<rect x="290" y="150" width="245" height="245" className="story-paper story-paper-a" />
						<path d="M 322 198 H 502 M 322 228 H 480 M 322 258 H 502" className="story-copy-line" />
					</g>
				</g>

				<g className="story-page story-page-b">
					<g transform="rotate(3 422.5 632.5)">
						<rect x="302" y="522" width="245" height="245" className="story-page-shadow" />
						<rect x="290" y="510" width="245" height="245" className="story-paper story-paper-b" />
						<path d="M 322 558 H 502 M 322 588 H 480 M 322 618 H 502" className="story-copy-line" />
					</g>
				</g>

				<g className="story-page story-page-result">
					<rect x="612" y="262" width="270" height="390" className="story-page-shadow" />
					<rect x="600" y="250" width="270" height="390" className="story-paper story-paper-base" />
					<path d="M 632 300 H 835 M 632 332 H 810 M 632 364 H 835" className="story-copy-line" />
					<rect x="630" y="438" width="190" height="82" className="story-result-a" />
					<rect x="630" y="540" width="190" height="82" className="story-result-b" />
					<path d="M 650 458 H 800 M 650 480 H 780 M 650 502 H 800 M 650 560 H 800 M 650 582 H 780 M 650 604 H 800" className="story-result-copy" />
				</g>
				<g className="story-transfer story-transfer-a">
					<rect x="322" y="288" width="178" height="15" className="story-transfer-line" />
					<rect x="322" y="310" width="150" height="15" className="story-transfer-line" />
					<rect x="322" y="332" width="170" height="15" className="story-transfer-line" />
						<animateMotion path="M 0 0 L 308 150" begin="1.45s" dur="0.8s" fill="remove" />
				</g>
				<g className="story-transfer story-transfer-b">
					<rect x="322" y="650" width="178" height="15" className="story-transfer-line" />
					<rect x="322" y="672" width="150" height="15" className="story-transfer-line" />
					<rect x="322" y="694" width="170" height="15" className="story-transfer-line" />
						<animateMotion path="M 0 0 L 308 -110" begin="1.45s" dur="0.8s" fill="remove" />
				</g>

				<g className="story-commit-nodes">
					<rect x="269" y="429" width="32" height="32" className="story-node story-node-split" />
					<rect x="562" y="419" width="32" height="32" className="story-node story-node-merge" />
				</g>

				<g className="story-sticker sticker-v1">
					<rect x="34" y="278" width="76" height="44" className="story-sticker-shadow" />
					<rect x="22" y="266" width="76" height="44" className="story-sticker-face sticker-face-lime" />
					<text x="60" y="295" textAnchor="middle" className="story-sticker-text">v1</text>
				</g>
				<g className="story-sticker sticker-a">
					<rect x="433" y="120" width="124" height="46" className="story-sticker-shadow" />
					<rect x="421" y="108" width="124" height="46" className="story-sticker-face sticker-face-lime" />
					<text x="483" y="138" textAnchor="middle" className="story-sticker-text">idea A</text>
				</g>
				<g className="story-sticker sticker-b">
					<rect x="433" y="737" width="124" height="46" className="story-sticker-shadow" />
					<rect x="421" y="725" width="124" height="46" className="story-sticker-face sticker-face-coral" />
					<text x="483" y="755" textAnchor="middle" className="story-sticker-text">idea B</text>
				</g>
				<g className="story-sticker sticker-merged">
					<rect x="754" y="221" width="132" height="48" className="story-sticker-shadow" />
					<rect x="742" y="209" width="132" height="48" className="story-sticker-face sticker-face-light" />
					<text x="808" y="239" textAnchor="middle" className="story-sticker-text">merged</text>
				</g>
			</svg>
		</div>
	);
}
