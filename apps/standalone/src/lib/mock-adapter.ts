import type {
	NewReviewFlag,
	PastProject,
	PreCheckResult,
	QueueItem,
	ReviewAdapter,
	ReviewDecision,
	ReviewFlag,
	RubricItem,
	ShipSnapshot
} from '@urtk/types';

const MU_ATLAS_RAW = 'https://raw.githubusercontent.com/httperry/muAtlas/main';
const MU_ATLAS_BLOB = 'https://github.com/httperry/muAtlas/blob/main';

const MOCK_SHIPS: Record<string, ShipSnapshot> = {
	'ship-hw-1': {
		id: 'ship-hw-1',
		shipNumber: 1,
		projectId: 'proj-muatlas',
		projectName: 'Project μAtlas',
		projectDescription:
			'A custom carrier board designed to squeeze every ounce of performance out of the LattePanda Mu (Intel N100) — compact open-source NAS and home server.',
		projectVersion: 3,
		makerId: 'maker-perry',
		makerName: 'Priyadarshan Mahankuda',
		maker: {
			id: 'maker-perry',
			fullName: 'Priyadarshan Mahankuda',
			firstName: 'Priyadarshan',
			lastName: 'Mahankuda',
			slackId: 'U07PERRY01',
			slackUsername: 'httperry',
			githubUsername: 'httperry',
			trackerUserId: 'trk_perry_0101',
			yswsEligible: true,
			verificationStatus: 'verified'
		},
		kind: 'hardware',
		tier: 3,
		shipType: 'new',
		stage: 'review',
		createdAt: '2026-11-13T16:52:54Z',
		repoUrl: 'https://github.com/httperry/muAtlas',
		repoCommitSha: '4b83859276bb2c08c39254dbabe26020041641a7',
		demoUrl: 'https://github.com/httperry/muAtlas#board-preview',
		journalUrl: 'https://github.com/httperry/muAtlas/blob/main/JOURNAL.md',
		makerNotes:
			'Custom carrier board for the LattePanda Mu compute module with dual M.2 NVMe slots, SATA, 2.5GbE, HDMI, and 4x USB-A.',
		readmeMarkdown: `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="${MU_ATLAS_RAW}/Resources/Icons/Icon%20Exports/Icon-macOS-Default-1024@1x.png">
  <source media="(prefers-color-scheme: light)" srcset="${MU_ATLAS_RAW}/Resources/Icons/Icon%20Exports/Icon-macOS-Dark-1024@1x.png">
  <img alt="μAtlas Icon" src="${MU_ATLAS_RAW}/Resources/Icons/Icon%20Exports/Icon-macOS-Default-1024@1x.png" width="100">
</picture>

# Project μAtlas

![Status](https://img.shields.io/badge/Status-In%20Development-orange?style=flat-square)
![Compute](https://img.shields.io/badge/SoC-Intel%20N100-lightgrey?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)

**A custom carrier board for the LattePanda Mu (Intel N100) - built as a compact, open-source NAS and home server.**

---

**Navigate:** [Schematics](${MU_ATLAS_BLOB}/Schematics/README.md) · [PCB](${MU_ATLAS_BLOB}/PCB/README.md) · [BOM](${MU_ATLAS_BLOB}/BOM/README.md) · [Resources](${MU_ATLAS_BLOB}/Resources/README.md)

---

## Overview

![Hero Image](${MU_ATLAS_RAW}/Resources/blender_renders/h5715ib4.png)

Project μAtlas is a custom PCB carrier board for the LattePanda Mu compute module. It includes an I/O of HDMI ports, SATA ports, NVMe Ports for Stoarge and Networking, and USB ports :oke:
The project was designed in mind to use as a home server and running VMs, NAS, etc. on it

For detailed specs, see the [Schematics](${MU_ATLAS_BLOB}/Schematics/README.md), [PCB](${MU_ATLAS_BLOB}/PCB/README.md), and [BOM](${MU_ATLAS_BLOB}/BOM/README.md).

For Blender Renders, see [Blender Renders](https://github.com/httperry/muAtlas/tree/main/Resources/blender_renders)

---

## Board Preview

<p align="center">
  <img src="${MU_ATLAS_RAW}/Resources/PCB_Images/Screenshot%202026-10-24%20120139.png" alt="μAtlas 3D Isometric View" width="850">
</p>

| Top Side (SoM & Power Rails) | Bottom Side (Dual M.2 & RTC Battery) |
|:---:|:---:|
| <img src="${MU_ATLAS_RAW}/Resources/PCB_Images/Screenshot%202026-10-24%20120110.png" alt="Top View" width="420"> | <img src="${MU_ATLAS_RAW}/Resources/PCB_Images/Screenshot%202026-10-24%20120121.png" alt="Bottom View" width="420"> |

<p align="center">
  <em>Rear I/O Profile (2.5GbE, HDMI, 4x USB-A):</em><br>
  <img src="${MU_ATLAS_RAW}/Resources/PCB_Images/Screenshot%202026-10-24%20120157.png" alt="Rear I/O Profile View" width="850">
</p>

---

## Progress

| Module | Status | Schematic |
|---|---|---|
| PWR Management | ![Complete](https://img.shields.io/badge/Schematic-Complete-brightgreen?style=flat-square) | [View](${MU_ATLAS_BLOB}/Schematics/PWR%20Management/README.md) |
| SATA Connections | ![Complete](https://img.shields.io/badge/Schematic-Complete-brightgreen?style=flat-square) | [View](${MU_ATLAS_BLOB}/Schematics/SATA%20Connections/README.md) |
| SO-DIMM Connections | ![Complete](https://img.shields.io/badge/Schematic-Complete-brightgreen?style=flat-square) | [View](${MU_ATLAS_BLOB}/Schematics/SO-DIMM%20Connections/README.md) |
| NVMe Connections | ![Complete](https://img.shields.io/badge/Schematic-Complete-brightgreen?style=flat-square) | [View](${MU_ATLAS_BLOB}/Schematics/NVMe%20Connections/README.md) |
| IO Connections | ![Complete](https://img.shields.io/badge/Schematic-Complete-brightgreen?style=flat-square) | [View](${MU_ATLAS_BLOB}/Schematics/IO%20Connections/README.md) |
| PCB Layout & Routing | ![Complete](https://img.shields.io/badge/Status-Complete-brightgreen?style=flat-square) | [View](${MU_ATLAS_BLOB}/PCB/README.md) |
| Fabrication & Assembly | ![Ready](https://img.shields.io/badge/Files-Ready-brightgreen?style=flat-square) | [View](${MU_ATLAS_BLOB}/PCB/Fabrication/README.md) |

## License

MIT — see [LICENSE](${MU_ATLAS_BLOB}/LICENSE).

---

<img src="https://assets.hackclub.com/flag-standalone.svg" alt="Hack Club" width="48"> &nbsp; A [Hack Club](https://hackclub.com) project.`,
		journalMarkdown: `# Build Journal

## Day 1 — Schematic
- Placed RP2040, W25Q16 flash, and 12MHz crystal
- Added ESD protection on D+/D-

## Day 2 — PCB Layout
- 2-layer board, 82 x 68 mm
- Routed USB diff pair cleanly under 50mm

## Day 3 — Case CAD
- Modeled top/bottom plates in FreeCAD and exported STEP`,
		journalEntries: [
			{
				id: 'je-hw-1',
				title: 'Schematic Capture & MCU Bring-up',
				loggedAt: '2026-12-12T14:00:00Z',
				hours: 4.25,
				content:
					'Placed **RP2040**, `W25Q16` QSPI flash, 12 MHz crystal, and SSD1306 OLED header. Inline check: $V_{\\text{dd}} = 3.3\\,\\text{V}$ and $I_{\\text{max}} \\approx 120\\,\\text{mA}$. :sparkles:\n\n```c\n// Quick debounce sanity check\n#define DEBOUNCE_MS 5\n\nbool read_key(uint8_t row, uint8_t col) {\n    return (matrix_state[row] >> col) & 1u;\n}\n```\n\n- [x] Double-checked `3V3` decoupling caps on every `IOVDD` pin\n- [x] Verified switch matrix diode orientation (`1N4148`)\n- [ ] Test deep-sleep current draw after assembly'
			},
			{
				id: 'je-hw-2',
				title: 'PCB Layout & USB Routing',
				loggedAt: '2026-12-15T16:30:00Z',
				hours: 6.25,
				lapseLinks: [
					{ label: 'KiCad routing session', url: 'https://lapse.hackclub.com/demo/macropad-pcb' }
				],
				content:
					'Routed the 2-layer board (`82 × 68 mm`) with a clean ground pour on `B.Cu`. Target differential impedance:\n\n$$Z_{\\text{diff}} \\approx 90\\,\\Omega \\pm 10\\%, \\qquad \\Delta L < 0.15\\,\\text{mm}$$\n\n> **Note:** Moved `TVS` ESD diodes right behind `J1` to shorten the stub length before the RP2040 D+/D− pins.\n\n| Trace | Width | Length | Layer |\n| --- | --- | --- | --- |\n| `USB_DP` | 0.28 mm | 41.2 mm | `F.Cu` |\n| `USB_DM` | 0.28 mm | 41.1 mm | `F.Cu` |\n| `SDA / SCL` | 0.25 mm | 28.4 mm | `F.Cu` |\n\n```typescript\nconst checkDiffPair = (lenA: number, lenB: number) =>\n  Math.abs(lenA - lenB) < 0.15;\n```\n\n- Length-matched D+/D− under `50 mm`\n- Exported production Gerbers — ~~2 unrouted nets~~ **0 unrouted nets** :shipit:'
			},
			{
				id: 'je-hw-3',
				title: 'Case CAD, Gasket Fit & Test Render',
				loggedAt: '2026-12-18T19:15:00Z',
				hours: 4.5,
				lapseLinks: [
					{ label: 'Top plate sculpt', url: 'https://lapse.hackclub.com/demo/macropad-case-1' },
					{ label: 'Gasket clearance check', url: 'https://lapse.hackclub.com/demo/macropad-case-2' }
				],
				content:
					'# Final Enclosure Pass :rocket:\n\n## Mechanical Fit & Tolerances\n\nModeled the top and bottom gasket plates in FreeCAD and exported clean `.step` assemblies. Verified M2 heat-set insert boss thickness ($t \\ge 2.2\\,\\text{mm}$) and encoder knob clearance ($r = 9.5\\,\\text{mm}$).\n\n### Gasket & Mounting Details\n\n![Macropad Mini v2 render](/images/macropad-cover.svg)\n\n#### Torque Calculation\n\n```python\ndef torque_nm(force_n: float, radius_m: float) -> float:\n    return round(force_n * radius_m, 4)\n```\n\n##### Print Settings\n\n- Layer height: `0.16 mm` PLA+\n- Infill: `25%` gyroid\n\n###### Checklist Notes\n\n- Added 1.5 mm Poron gasket lip around the perimeter\n- Verified keypress travel with Cherry & Gateron housings\n- Re-exported `cad/top_case.step`, `cad/bottom_case.step`, and `cad/knob.stl` :yay:'
			}
		],
		bomTotalDeclared: 34.5,
		coverImageUrl: `${MU_ATLAS_RAW}/Resources/PCB_Images/Screenshot%202026-10-24%20120139.png`,
		hours: {
			rawHours: 23.0,
			source: 'journal + code-tracker + lapses',
			breakdown: [
				{ label: 'Journal', hours: 15, kind: 'journal', note: 'Schematic, PCB layout, and FreeCAD enclosure logs' },
				{ label: 'code-tracker', hours: 3, kind: 'code-tracker', note: 'QMK keymap & firmware coding' },
				{ label: 'Lapses', hours: 5, kind: 'lapses', note: 'Captured KiCad & FreeCAD timelapse sessions' }
			]
		},
		pastReviews: [
			{
				id: 'pr-hw-3',
				shipNumber: 2,
				projectVersion: 2,
				pass: 'second_pass',
				outcome: 'changes_requested',
				reviewerName: 'Elena Vance',
				reviewedAt: '2026-12-16T17:40:00Z',
				loggedHours: 19.5,
				approvedHours: 0,
				deflationJustification: 'Paused pending cover photo & updated enclosure STEP export.',
				noteToMaker: 'Great PCB routing! Please add a clear cover image of your CAD render and include the supplier link for the OLED display before re-shipping.'
			},
			{
				id: 'pr-hw-2b',
				shipNumber: 1,
				projectVersion: 2,
				pass: 'sent_back',
				outcome: 'changes_requested',
				reviewerName: 'Devon Brooks',
				reviewedAt: '2026-12-14T11:20:00Z',
				loggedHours: 16.0,
				approvedHours: 0,
				justification: 'Shifted back to 1st pass — BOM pricing and OLED pull-ups need a fresh 1st-pass check before final sign-off.',
				noteToMaker: ''
			},
			{
				id: 'pr-hw-2',
				shipNumber: 1,
				projectVersion: 2,
				pass: 'first_pass',
				outcome: 'approved_with_hours_cut',
				reviewerName: 'Marcus Chen',
				reviewedAt: '2026-12-12T09:15:00Z',
				loggedHours: 16.0,
				approvedHours: 13.5,
				deflationJustification: 'Trimmed 2h 30m of repeated footprint library tweaks without matching schematic updates.',
				noteToMaker: 'Solid v1 schematic and switch matrix. Once you fix the OLED pull-up resistors and re-run ERC, this looks great.'
			},
			{
				id: 'pr-hw-1',
				shipNumber: 1,
				projectVersion: 1,
				pass: 'first_pass',
				outcome: 'changes_requested',
				reviewerName: 'Priya Nair',
				reviewedAt: '2026-12-08T15:05:00Z',
				loggedHours: 11.25,
				approvedHours: 0,
				deflationJustification: 'Returned early — missing Gerbers zip and incomplete BOM quantities.',
				noteToMaker: 'Love the compact rotary encoder layout! Please export your Gerber zip and double-check the BOM count for the Kailh hotswap sockets.'
			}
		],
		cadFiles: [],
		pcbFiles: [
			'PCB/ProPrj_μAtlas-Pro_2026-10-24.epro',
			'PCB/Fabrication/Gerber_μAtlas_PCB_2026-10-24.zip',
			'PCB/Fabrication/PickAndPlace_μAtlas_PCB_2026_10_24.csv',
			'Schematics/PWR Management/PWR_Management_2026-06-21.schdoc',
			'Schematics/PWR Management/SCH_μAtlas_2026-06-21.json',
			'Schematics/PWR Management/PWR Management.pdf',
			'Schematics/SATA Connections/SATA Ports.schdoc',
			'Schematics/SATA Connections/SCH_μAtlas_2026-06-21.json',
			'Schematics/SATA Connections/SATA Ports.pdf',
			'Schematics/NVMe Connections/Networking/NVMe_(Networking)_Ports.schdoc',
			'Schematics/NVMe Connections/Networking/SCH_μAtlas_2026-06-21.json',
			'Schematics/NVMe Connections/Networking/Networking.pdf',
			'Schematics/NVMe Connections/Storage/NVMe_(Storage)_Ports.schdoc',
			'Schematics/NVMe Connections/Storage/SCH_μAtlas_2026-06-22.json',
			'Schematics/NVMe Connections/Storage/Schematic_Atlas_2026-06-22.pdf',
			'Schematics/IO Connections/Ethernet/IO_Ethernet.schdoc',
			'Schematics/IO Connections/Ethernet/SCH_μAtlas_2026-06-22.json',
			'Schematics/IO Connections/Ethernet/Schematic_Atlas_2026-06-22.pdf',
			'Schematics/IO Connections/HDMI/IO_HDMI.schdoc',
			'Schematics/IO Connections/HDMI/SCH_μAtlas_2026-06-27.json',
			'Schematics/IO Connections/HDMI/Schematic_Atlas_2026-06-27.pdf',
			'Schematics/IO Connections/USB/IO_USB.schdoc',
			'Schematics/IO Connections/USB/SCH_μAtlas_2026-06-26.json',
			'Schematics/IO Connections/USB/Schematic_Atlas_2026-06-26.pdf'
		],
		hardwarePreviews: [
			{
				id: 'pcb-full',
				category: 'pcb',
				label: 'Full PCB Layout',
				path: 'PCB/PCB_μAtlas_PCB_2026-10-24.png',
				url: `${MU_ATLAS_RAW}/PCB/PCB_%CE%BCAtlas_PCB_2026-10-24.png`,
				rawUrl: `${MU_ATLAS_BLOB}/PCB/PCB_%CE%BCAtlas_PCB_2026-10-24.png`
			},
			{
				id: 'pcb-top',
				category: 'pcb',
				label: 'Top Side (SoM & Power)',
				path: 'Resources/PCB_Images/Screenshot 2026-10-24 120110.png',
				url: `${MU_ATLAS_RAW}/Resources/PCB_Images/Screenshot%202026-10-24%20120110.png`,
				rawUrl: `${MU_ATLAS_BLOB}/Resources/PCB_Images/Screenshot%202026-10-24%20120110.png`
			},
			{
				id: 'pcb-bottom',
				category: 'pcb',
				label: 'Bottom Side (Dual M.2)',
				path: 'Resources/PCB_Images/Screenshot 2026-10-24 120121.png',
				url: `${MU_ATLAS_RAW}/Resources/PCB_Images/Screenshot%202026-10-24%20120121.png`,
				rawUrl: `${MU_ATLAS_BLOB}/Resources/PCB_Images/Screenshot%202026-10-24%20120121.png`
			},
			{
				id: 'sch-pwr',
				category: 'schematic',
				label: 'PWR Management',
				path: 'Schematics/PWR Management/PWR Management.svg',
				url: `${MU_ATLAS_RAW}/Schematics/PWR%20Management/PWR%20Management.svg`,
				rawUrl: `${MU_ATLAS_BLOB}/Schematics/PWR%20Management/PWR%20Management.svg`
			},
			{
				id: 'sch-sata',
				category: 'schematic',
				label: 'SATA Ports',
				path: 'Schematics/SATA Connections/SATA Ports.svg',
				url: `${MU_ATLAS_RAW}/Schematics/SATA%20Connections/SATA%20Ports.svg`,
				rawUrl: `${MU_ATLAS_BLOB}/Schematics/SATA%20Connections/SATA%20Ports.svg`
			},
			{
				id: 'sch-nvme-net',
				category: 'schematic',
				label: 'NVMe (Networking)',
				path: 'Schematics/NVMe Connections/Networking/Networking.svg',
				url: `${MU_ATLAS_RAW}/Schematics/NVMe%20Connections/Networking/Networking.svg`,
				rawUrl: `${MU_ATLAS_BLOB}/Schematics/NVMe%20Connections/Networking/Networking.svg`
			},
			{
				id: 'sch-nvme-sto',
				category: 'schematic',
				label: 'NVMe (Storage)',
				path: 'Schematics/NVMe Connections/Storage/Schematic_Atlas_2026-06-22.svg',
				url: `${MU_ATLAS_RAW}/Schematics/NVMe%20Connections/Storage/Schematic_Atlas_2026-06-22.svg`,
				rawUrl: `${MU_ATLAS_BLOB}/Schematics/NVMe%20Connections/Storage/Schematic_Atlas_2026-06-22.svg`
			},
			{
				id: 'sch-eth',
				category: 'schematic',
				label: 'IO · Ethernet',
				path: 'Schematics/IO Connections/Ethernet/Schematic_Atlas_2026-06-22.svg',
				url: `${MU_ATLAS_RAW}/Schematics/IO%20Connections/Ethernet/Schematic_Atlas_2026-06-22.svg`,
				rawUrl: `${MU_ATLAS_BLOB}/Schematics/IO%20Connections/Ethernet/Schematic_Atlas_2026-06-22.svg`
			},
			{
				id: 'sch-hdmi',
				category: 'schematic',
				label: 'IO · HDMI',
				path: 'Schematics/IO Connections/HDMI/Schematic_Atlas_2026-06-27.svg',
				url: `${MU_ATLAS_RAW}/Schematics/IO%20Connections/HDMI/Schematic_Atlas_2026-06-27.svg`,
				rawUrl: `${MU_ATLAS_BLOB}/Schematics/IO%20Connections/HDMI/Schematic_Atlas_2026-06-27.svg`
			},
			{
				id: 'sch-usb',
				category: 'schematic',
				label: 'IO · USB',
				path: 'Schematics/IO Connections/USB/Schematic_Atlas_2026-06-26.svg',
				url: `${MU_ATLAS_RAW}/Schematics/IO%20Connections/USB/Schematic_Atlas_2026-06-26.svg`,
				rawUrl: `${MU_ATLAS_BLOB}/Schematics/IO%20Connections/USB/Schematic_Atlas_2026-06-26.svg`
			},
			{
				id: 'ren-iso',
				category: 'render',
				label: '3D Isometric',
				path: 'Resources/PCB_Images/Screenshot 2026-10-24 120139.png',
				url: `${MU_ATLAS_RAW}/Resources/PCB_Images/Screenshot%202026-10-24%20120139.png`,
				rawUrl: `${MU_ATLAS_BLOB}/Resources/PCB_Images/Screenshot%202026-10-24%20120139.png`
			},
			{
				id: 'ren-io',
				category: 'render',
				label: 'Rear I/O Profile',
				path: 'Resources/PCB_Images/Screenshot 2026-10-24 120157.png',
				url: `${MU_ATLAS_RAW}/Resources/PCB_Images/Screenshot%202026-10-24%20120157.png`,
				rawUrl: `${MU_ATLAS_BLOB}/Resources/PCB_Images/Screenshot%202026-10-24%20120157.png`
			}
		],
		files: [
			{
				path: 'README.md',
				name: 'README.md',
				kind: 'file',
				language: 'markdown',
				content: '# Macropad Mini v2\n\nRP2040 macropad with OLED and rotary encoder.\n'
			},
			{
				path: 'firmware',
				name: 'firmware',
				kind: 'dir',
				children: [
					{
						path: 'firmware/keymap.c',
						name: 'keymap.c',
						kind: 'file',
						language: 'c',
						content:
							'#include QMK_KEYBOARD_H\n\nconst uint16_t PROGMEM keymaps[][MATRIX_ROWS][MATRIX_COLS] = {\n    [0] = LAYOUT(\n        KC_MUTE, KC_MEDIA_PREV_TRACK, KC_MEDIA_PLAY_PAUSE, KC_MEDIA_NEXT_TRACK,\n        KC_COPY, KC_PASTE, KC_UNDO, KC_REDO,\n        KC_1,    KC_2,     KC_3,    KC_ENTER\n    )\n};\n'
					}
				]
			},
			{
				path: 'bom.csv',
				name: 'bom.csv',
				kind: 'file',
				language: 'csv',
				content: 'ref,part,qty,unit_price\nU1,RP2040,1,0.80\nJ1,USB-C 16P,1,0.35\nSW1-12,Gateron Yellow,12,0.28\n'
			}
		],
		commits: [
			{
				sha: 'a94c2f18b7e21d9f0123456789abcdef12345678',
				shortSha: 'a94c2f1',
				message: 'Export final STEP case and production gerbers',
				author: 'Maya Chen',
				timestamp: '2026-12-19T14:05:00Z',
				filesChanged: 6,
				insertions: 120,
				deletions: 14
			}
		],
		diffSinceLastShip: [],
		bom: [
			{ ref: 'C105876', part: 'RC0402JR-07330RL (330Ω 0402)', quantity: 100, unitPrice: 0.0019, supplier: 'LCSC', verified: true },
			{ ref: 'C2915631', part: 'SMTSO2530CTJ Standoffs', quantity: 5, unitPrice: 0.079, supplier: 'LCSC', verified: true },
			{ ref: 'C398370', part: 'TLV62568DRLR Buck Reg 1A', quantity: 5, unitPrice: 0.3033, supplier: 'LCSC', verified: true },
			{ ref: 'C20607729', part: 'AR03BTS1002 (10kΩ ±0.1% 0603)', quantity: 5, unitPrice: 0.2571, supplier: 'LCSC', verified: true },
			{ ref: 'C126900', part: 'CR0603FA1001G (1kΩ ±1% 0603)', quantity: 100, unitPrice: 0.0095, supplier: 'LCSC', verified: true },
			{ ref: 'C191915', part: 'ERA2AEB103X (10kΩ ±0.1% 0402)', quantity: 5, unitPrice: 0.0935, supplier: 'LCSC', verified: true },
			{ ref: 'C41425435', part: 'APCI01083-P001A (75P SMD Conn)', quantity: 1, unitPrice: 1.1519, supplier: 'LCSC', verified: false }
		],
		drcReport: {
			tool: 'kicad-cli 8.0',
			passed: false,
			errors: 0,
			warnings: 2,
			violations: [
				{
					severity: 'warning',
					code: 'silk_over_copper',
					message: 'Silkscreen clipped over solder mask aperture on SW4',
					location: 'F.Silkscreen @ (42.1mm, 18.4mm)'
				},
				{
					severity: 'warning',
					code: 'clearance',
					message: 'Mounting hole M2 courtyard close to edge cut (0.45mm)',
					location: 'Edge.Cuts @ (3.2mm, 3.2mm)'
				}
			]
		},
		ercReport: {
			tool: 'kicad-cli 8.0',
			passed: true,
			errors: 0,
			warnings: 0,
			violations: []
		}
	},
	'ship-sw-2': {
		id: 'ship-sw-2',
		shipNumber: 2,
		projectId: 'proj-focustimer',
		projectName: 'FocusTimer CLI',
		projectDescription:
			'Terminal Pomodoro timer written in Rust with desktop notifications and session logs.',
		projectVersion: 2,
		makerId: 'maker-arjun',
		makerName: 'Arjun Patel',
		maker: {
			id: 'maker-arjun',
			fullName: 'Arjun Patel',
			firstName: 'Arjun',
			lastName: 'Patel',
			slackId: 'U08ARJN77Q',
			slackUsername: 'arjunp',
			githubUsername: 'arjun-patel-dev',
			trackerUserId: 'trk_arjun_4421',
			yswsEligible: true,
			verificationStatus: 'verified'
		},
		kind: 'software',
		tier: 1,
		shipType: 'resubmission',
		stage: 'review',
		createdAt: '2026-12-20T08:12:00Z',
		repoUrl: 'https://github.com/example/focustimer-cli',
		repoCommitSha: 'f3c91a44d2b09876543210fedcba9876543210ab',
		previousShipCommitSha: '9b22d011e8a11223344556677889900aabbccdde',
		previousReviewerName: 'You',
		previousFeedback: 'Nice start! Please add unit tests for session pause/resume and fix the README install steps.',
		priorityForCurrentReviewer: true,
		demoUrl: 'https://example.com/focustimer-demo',
		makerNotes: 'Fixed README install command and added full unit tests for timer state transitions.',
		usedAi: true,
		aiUsageDetails: 'Used autocomplete for test boilerplate; core timer state machine written manually.',
		readmeMarkdown: `# FocusTimer CLI

Terminal Pomodoro timer with desktop notifications and session logs.

## Install
\`\`\`sh
cargo install --path .
\`\`\`

## Usage
\`focustimer start --minutes 25\``,
		journalMarkdown: `# Resubmission Notes

- Added 6 unit tests covering pause, resume, reset, and completion
- Fixed typo in README install command`,
		hours: {
			rawHours: 8.0,
			aiPercent: 18,
			source: 'code-tracker + journal + lapses',
			breakdown: [
				{ label: 'code-tracker', hours: 5, kind: 'code-tracker', note: 'CLI implementation & state machine' },
				{ label: 'Journal', hours: 2, kind: 'journal', note: 'Architecture & test notes' },
				{ label: 'Lapses', hours: 1, kind: 'lapses', note: 'Terminal demo recording' }
			]
		},
		pastReviews: [
			{
				id: 'pr-sw-1',
				shipNumber: 1,
				pass: 'first_pass',
				outcome: 'changes_requested',
				reviewerName: 'You',
				reviewedAt: '2026-12-18T11:20:00Z',
				loggedHours: 7.0,
				approvedHours: 5.5,
				deflationJustification: 'Trimmed 1.5h of boilerplate setup before core timer logic.',
				noteToMaker: 'Nice start! Please add unit tests for session pause/resume and fix the README install steps.'
			},
			{
				id: 'pr-sw-0',
				shipNumber: 0,
				pass: 'first_pass',
				outcome: 'rejected',
				reviewerName: 'Sam Rivera',
				reviewedAt: '2026-12-11T09:05:00Z',
				loggedHours: 2.0,
				approvedHours: 0,
				noteToMaker: 'Missing working repo link and cover image on initial draft submission.'
			}
		],
		files: [
			{
				path: 'src',
				name: 'src',
				kind: 'dir',
				children: [
					{
						path: 'src/timer.rs',
						name: 'timer.rs',
						kind: 'file',
						language: 'rust',
						content:
							'pub enum TimerState {\n    Idle,\n    Running { remaining_secs: u64 },\n    Paused { remaining_secs: u64 },\n}\n\nimpl TimerState {\n    pub fn pause(self) -> Self {\n        match self {\n            Self::Running { remaining_secs } => Self::Paused { remaining_secs },\n            other => other,\n        }\n    }\n}\n'
					}
				]
			},
			{
				path: 'README.md',
				name: 'README.md',
				kind: 'file',
				language: 'markdown',
				content: '# FocusTimer CLI\n\nInstall with `cargo install --path .`\n'
			}
		],
		commits: [
			{
				sha: 'f3c91a44d2b09876543210fedcba9876543210ab',
				shortSha: 'f3c91a4',
				message: 'Add pause/resume unit tests and fix README install command',
				author: 'Arjun Patel',
				timestamp: '2026-12-20T08:02:00Z',
				filesChanged: 2,
				insertions: 48,
				deletions: 4
			}
		],
		diffSinceLastShip: [
			{
				path: 'README.md',
				status: 'modified',
				insertions: 1,
				deletions: 1,
				hunks: [
					{ kind: 'hunk', content: '@@ -6,3 +6,3 @@' },
					{ kind: 'del', oldLine: 7, content: 'cargo install focustimer' },
					{ kind: 'add', newLine: 7, content: 'cargo install --path .' }
				]
			},
			{
				path: 'src/timer.rs',
				status: 'modified',
				insertions: 18,
				deletions: 0,
				hunks: [
					{ kind: 'hunk', content: '@@ -12,0 +13,18 @@' },
					{ kind: 'add', newLine: 13, content: '#[cfg(test)]' },
					{ kind: 'add', newLine: 14, content: 'mod tests {' },
					{ kind: 'add', newLine: 15, content: '    use super::*;' },
					{ kind: 'add', newLine: 16, content: '    #[test]' },
					{ kind: 'add', newLine: 17, content: '    fn pause_preserves_remaining_secs() {' },
					{ kind: 'add', newLine: 18, content: '        let s = TimerState::Running { remaining_secs: 42 }.pause();' },
					{ kind: 'add', newLine: 19, content: '        assert!(matches!(s, TimerState::Paused { remaining_secs: 42 }));' },
					{ kind: 'add', newLine: 20, content: '    }' },
					{ kind: 'add', newLine: 21, content: '}' }
				]
			}
		],
		bom: []
	}
};

const MOCK_PAST: Record<string, PastProject[]> = {
	'maker-maya': [
		{
			id: 'past-1',
			name: 'USB-C PD Trigger Board',
			kind: 'hardware',
			shipCount: 1,
			lastStatus: 'approved',
			totalHoursApproved: 9.5,
			repoUrl: 'https://github.com/example/pd-trigger',
			lastReviewedAt: '2026-10-14T12:00:00Z',
			reviewerNote: 'Clean layout, well-documented BOM.'
		}
	],
	'maker-arjun': [
		{
			id: 'past-2',
			name: 'Markdown Note Sync',
			kind: 'software',
			shipCount: 2,
			lastStatus: 'approved',
			totalHoursApproved: 11.0,
			repoUrl: 'https://github.com/example/md-sync',
			lastReviewedAt: '2026-11-02T18:00:00Z',
			reviewerNote: 'Solid CLI and clear commits.'
		}
	]
};

const MOCK_RUBRIC: RubricItem[] = [
	{
		id: 'r-readme',
		kind: 'both',
		key: 'readme_clear',
		label: 'README explains what it does & how to run',
		required: true,
		sortOrder: 1
	},
	{
		id: 'r-original',
		kind: 'both',
		key: 'original_work',
		label: 'Appears to be original work (no double-dip)',
		required: true,
		sortOrder: 2
	},
	{
		id: 'r-pcb',
		kind: 'hardware',
		key: 'drc_clean',
		label: 'DRC/ERC reviewed with no blocking errors',
		required: true,
		sortOrder: 3
	},
	{
		id: 'r-bom',
		kind: 'hardware',
		key: 'bom_matches',
		label: 'BOM pricing matches declared total',
		required: true,
		sortOrder: 4
	},
	{
		id: 'r-demo',
		kind: 'software',
		key: 'runs_or_demo',
		label: 'Demo / app behavior verified',
		required: true,
		sortOrder: 3
	}
];

export function createMockAdapter(): ReviewAdapter {
	const flagsByShip: Record<string, ReviewFlag[]> = {
		'ship-hw-1': [],
		'ship-sw-2': [
			{
				id: 'flag-1',
				source: 'mcp',
				kind: 'hours_check',
				severity: 'info',
				summary: '18% AI-assisted lines detected in test suite (matches disclosure).',
				createdAt: '2026-12-20T08:15:00Z'
			}
		]
	};

	return {
		async listQueue(): Promise<QueueItem[]> {
			return Object.values(MOCK_SHIPS).map((s) => ({
				id: s.id,
				projectName: s.projectName,
				makerName: s.makerName,
				kind: s.kind,
				tier: s.tier,
				shipType: s.shipType,
				stage: s.stage,
				createdAt: s.createdAt,
				priorityForYou: s.priorityForCurrentReviewer,
				flagCount: (flagsByShip[s.id] ?? []).length,
				highFlagCount: (flagsByShip[s.id] ?? []).filter((f) => f.severity === 'high').length
			}));
		},
		async loadShip(id) {
			const s = MOCK_SHIPS[id];
			if (!s) throw new Error(`Unknown ship: ${id}`);
			return s;
		},
		async loadPastProjects(makerId) {
			return MOCK_PAST[makerId] ?? [];
		},
		async loadRubric(ctx) {
			return MOCK_RUBRIC.filter((r) => r.kind === 'both' || r.kind === ctx.kind).sort(
				(a, b) => a.sortOrder - b.sortOrder
			);
		},
		async loadPreChecks(shipId): Promise<PreCheckResult[]> {
			if (shipId === 'ship-hw-1') {
				return [
					{
						id: 'pc-1',
						checkKey: 'kicad_erc',
						status: 'pass',
						summary: '0 errors, 0 warnings',
						createdAt: '2026-12-19T14:21:00Z'
					},
					{
						id: 'pc-2',
						checkKey: 'kicad_drc',
						status: 'warn',
						summary: '0 errors, 2 warnings (silk/edge clearance)',
						createdAt: '2026-12-19T14:21:00Z'
					},
					{
						id: 'pc-3',
						checkKey: 'bom_sanity',
						status: 'pass',
						summary: 'Computed $36.10 vs declared $34.50 (+$1.60)',
						createdAt: '2026-12-19T14:21:00Z'
					}
				];
			}
			return [
				{
					id: 'pc-4',
					checkKey: 'repo_reachable',
					status: 'pass',
					summary: 'Public GitHub repo cloned at f3c91a4',
					createdAt: '2026-12-20T08:13:00Z'
				},
				{
					id: 'pc-5',
					checkKey: 'readme_present',
					status: 'pass',
					summary: 'README.md found with install instructions',
					createdAt: '2026-12-20T08:13:00Z'
				}
			];
		},
		async loadFlags(shipId) {
			return flagsByShip[shipId] ?? [];
		},
		async saveCheck() {
			// In-memory mock
		},
		async addFlag(shipId, flag: NewReviewFlag) {
			const created: ReviewFlag = {
				...flag,
				id: `flag-${Date.now()}`,
				createdAt: new Date().toISOString()
			};
			flagsByShip[shipId] = [created, ...(flagsByShip[shipId] ?? [])];
			return created;
		},
		async submitDecision(_shipId, _decision: ReviewDecision) {
			// In-memory mock
		},
		async loadSlackEmojis(names) {
			// Proxy live Slack emojis from local host server when running; fall back cleanly.
			const out: Record<string, string> = {};
			try {
				const res = await fetch(
					`/api/emojis?names=${encodeURIComponent(names.join(','))}`
				);
				if (res.ok) {
					const data = (await res.json()) as { emojis?: Record<string, string> };
					if (data.emojis) {
						Object.assign(out, data.emojis);
					}
				}
			} catch {
				// Offline fallback below
			}
			const fallback: Record<string, string> = {
				shipit:
					"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Ctext y='19' font-size='18'%3E%F0%9F%9A%80%3C/text%3E%3C/svg%3E",
				rocket:
					"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Ctext y='19' font-size='18'%3E%F0%9F%9A%80%3C/text%3E%3C/svg%3E",
				sparkles:
					"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Ctext y='19' font-size='18'%3E%E2%9C%A8%3C/text%3E%3C/svg%3E",
				yay:
					"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Ctext y='19' font-size='18'%3E%F0%9F%8E%89%3C/text%3E%3C/svg%3E"
			};
			for (const n of names) {
				if (!out[n] && fallback[n]) out[n] = fallback[n];
			}
			return out;
		}
	};
}
