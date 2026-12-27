import { CAR } from "@/lib/standings/air";
import { SLOT, SPOKE } from "@/lib/standings/wheels";

/** The page's drawings, each once: every car, wheel and helmet on it is a copy in its own colour (--paint; grey without one). */
const BODY = "side-car";
const WHEEL = "side-wheel";
const HELMET = "helmet";
const paint = (colour?: string) => (colour ? ({ "--paint": colour } as React.CSSProperties) : undefined);

const SLOTS = Array.from({ length: 48 }, (_, i) => (
  <path key={i} transform={`rotate(${(i * SLOT) / 2})`} d="M-1-59L1-59 1-54-1-54Z" fill={i % 2 ? "#656d73" : "#373d43"} />
));
const SPOKES = Array.from({ length: 15 }, (_, i) => (
  <g key={i} transform={`rotate(${i * SPOKE})`}>
    <path d="M-3-23Q-8-35-7-48L-2-54 3-54 4-49Q0-36 4-24Z" fill="#444b52" stroke="#0a0c0f" strokeWidth="1.1" />
    <path d="M-3-26Q-7-38-5-48L-2-51" fill="none" stroke="#9da5ab" strokeWidth="0.8" />
    <path d="M6-42L8-49" stroke="#747c82" strokeWidth="1.2" />
  </g>
));
const BOLTS = Array.from({ length: 8 }, (_, i) => (
  <circle key={i} transform={`rotate(${i * 45})`} cy="-22.5" r="1.8" fill="#858d93" stroke="#07090c" strokeWidth="0.8" />
));

export function Drawings() {
  return (
    <svg aria-hidden="true" width="0" height="0" className="absolute">
      <defs>
        <pattern id="standings-carbon" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(26)">
          <rect width="7" height="7" fill="#1b1e23" />
          <path d="M0 0V7M3.5 0V7" stroke="#3a3f45" strokeWidth="0.8" />
        </pattern>
        <pattern id="standings-engrave" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(32)">
          <path d="M0 0V5" stroke="#687077" strokeWidth="1.1" />
        </pattern>
        <pattern id="standings-mesh" width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M0 3L3 0 6 3 3 6Z" fill="none" stroke="#51565c" strokeWidth="0.7" />
        </pattern>
        <g id={WHEEL}>
          <circle r="92" fill="#101216" stroke="#0b0d10" strokeWidth="2.6" />
          <circle r="89" fill="none" stroke="#4b5056" strokeWidth="1.2" />
          <circle r="86.8" fill="none" stroke="#30343a" strokeWidth="0.9" />
          <circle r="83.6" fill="none" stroke="#555b61" strokeWidth="0.6" />
          <circle r="73" fill="none" stroke="#383c42" strokeWidth="1" />
          <circle r="70.5" fill="none" stroke="#4d535a" strokeWidth="1.1" />
          <circle r="67" fill="#191c20" stroke="#06080b" strokeWidth="3" />
          <circle r="64.6" fill="#252a30" stroke="#858c91" strokeWidth="1" />
          <circle r="61.5" fill="#0b0d11" stroke="#41464b" strokeWidth="2" />
          <circle r="57.4" fill="url(#standings-carbon)" stroke="#9ba1a6" strokeWidth="0.85" />
          <circle r="52" fill="#2a2f35" stroke="#080a0d" strokeWidth="2" />
          <circle r="47" fill="#15181c" stroke="#5a6066" strokeWidth="1.1" />
          {SLOTS}
          <path d="M-25-74A78 78 0 0 1 32-71M-62 47A78 78 0 0 1-74-24" stroke="#a8aeb1" strokeWidth="2.1" strokeLinecap="round" fill="none" />
          <path d="M38-68A78 78 0 0 1 55-55M-17 76A78 78 0 0 1-38 68" stroke="#d5d8d8" strokeWidth="1.3" fill="none" />
          <path d="M58 47A75 75 0 0 1 31 68" stroke="var(--paint, #A3A9B0)" strokeWidth="3.2" strokeLinecap="round" fill="none" />
          {SPOKES}
          <circle r="29" fill="#15191e" stroke="#07090c" strokeWidth="2" />
          <circle r="25" fill="none" stroke="#62696f" strokeWidth="1.2" />
          <circle r="20.5" fill="#2d3339" stroke="#0b0d11" strokeWidth="2" />
          {BOLTS}
          <path d="M0-15 13-7.5 13 7.5 0 15-13 7.5-13-7.5Z" fill="#60676e" stroke="#0a0c10" strokeWidth="1.7" />
          <circle r="10.5" fill="#15191e" stroke="#a4aaae" strokeWidth="0.8" />
          <circle r="6.4" fill="#06080a" stroke="#51585e" strokeWidth="1.2" />
          <path d="M-3-3L3 3M3-3L-3 3" stroke="#a9afb2" strokeWidth="0.8" />
        </g>
        <g id={BODY} stroke="#15171b" strokeLinejoin="round" strokeLinecap="round">
          {/* The lower plane and rear suspension */}
          <path d="M279 258L357 252 447 260 574 253 854 247 1014 212 1111 235 1130 258 1095 269 1031 276 907 281 351 281 293 276Z" fill="#111419" strokeWidth="2.7" />
          <path d="M313 271L725 272 851 267 944 246 1084 247 1111 260 1030 268 904 277 342 277Z" fill="#454b51" strokeWidth="1.7" />
          <path d="M319 275L900 275 1030 264" fill="none" stroke="#bec3c5" strokeWidth="1.5" />
          <path d="M1061 268L1137 248 1149 251 1109 268 1077 273Z" fill="url(#standings-carbon)" strokeWidth="2.3" />
          <path d="M1060 250L1112 235 1132 238 1073 258Z" fill="#737a80" strokeWidth="2" />
          <path d="M1031 190L1124 167 1148 173 1068 216 1015 227Z" fill="#171a20" strokeWidth="2.6" />
          <path d="M1020 174L1133 160M1025 192L1137 166M1084 178L1125 210M1071 209L1134 188" fill="none" strokeWidth="6" />
          <path d="M1044 187L1135 166M1071 209L1135 186" fill="none" stroke="#8e969a" strokeWidth="1.15" />
          <path d="M1119 85L1129 201 1151 213 1157 202 1144 78Z" fill="url(#standings-carbon)" strokeWidth="2.5" />
          <path d="M1132 105L1140 188 1149 198" fill="none" stroke="#a8afb3" strokeWidth="1.35" />
          {/* Rear wing, slots and endplate */}
          <path d="M1075 45Q1073 39 1080 38L1187 29Q1192 29 1193 36L1192 55 1087 66Z" fill="#15181d" strokeWidth="2.5" />
          <path d="M1081 42L1187 33 1187 39 1084 50Z" fill="#e3e6e6" strokeWidth="1.3" />
          <path d="M1087 55L1189 43 1188 50 1092 63Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.4" />
          <path d="M1077 70L1182 56 1187 67 1102 86Z" fill="#22262c" strokeWidth="2.5" />
          <path d="M1086 71L1178 60" fill="none" stroke="#c9cdcf" strokeWidth="1.2" />
          <path d="M1102 72Q1101 61 1111 59L1187 50 1191 57 1187 136Q1186 144 1176 148L1146 159 1133 151 1123 102Z" fill="#1d2127" strokeWidth="2.7" />
          <path d="M1111 65L1183 57 1180 116 1164 128 1141 129 1134 100Z" fill="url(#standings-carbon)" strokeWidth="1.4" />
          <path d="M1111 65L1181 57 1180 69 1122 79Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.5" />
          <path d="M1139 138Q1162 140 1182 126L1181 136 1147 150Z" fill="#c9ced0" strokeWidth="1.5" />
          <path d="M1144 85L1176 80M1146 92L1176 87M1148 99L1176 94M1150 106L1176 101" fill="none" stroke="#71787e" strokeWidth="1.3" />
          <path d="M1122 91L1127 121 1135 135M1187 53L1186 116" fill="none" stroke="#b0b5b8" strokeWidth="1.1" />
          <path d="M1108 155L1185 147 1170 163 1114 171Z" fill="#15191d" strokeWidth="2.4" />
          <path d="M1119 159L1175 152" fill="none" stroke="#c7cbcd" strokeWidth="1.3" />
          {/* Front wing */}
          <path d="M10 273Q10 269 19 268L112 250 174 253 188 268 169 281 47 287 13 284Z" fill="#161a1f" strokeWidth="2.7" />
          <path d="M18 271L118 255 179 264 157 272 38 282 15 279Z" fill="url(#standings-carbon)" strokeWidth="1.4" />
          <path d="M43 252L137 231 179 236 164 246 63 264Z" fill="#aab0b3" strokeWidth="2.4" />
          <path d="M32 263L135 241 176 245 161 254 38 273Z" fill="#e5e8e8" strokeWidth="2.4" />
          <path d="M32 266L131 246 171 248" fill="none" stroke="var(--paint, #A3A9B0)" strokeWidth="3.6" />
          <path d="M18 278L104 274 177 265" fill="none" stroke="#9ba2a7" strokeWidth="1.5" />
          <path d="M18 250Q19 244 26 242L71 237Q78 237 78 243L74 277 66 283 18 283 13 279Z" fill="#1c2025" strokeWidth="2.8" />
          <path d="M22 248L72 242 69 252 18 260Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.6" />
          <path d="M18 266L70 257 68 276 25 278Z" fill="url(#standings-carbon)" strokeWidth="1.4" />
          <path d="M25 271L61 265M24 275L60 270" stroke="#798187" strokeWidth="1.1" />
          <path d="M89 224L101 258 110 256 105 220M137 212L142 244 154 242 155 211" fill="#15171b" strokeWidth="2" />
          {/* Wishbones and nose */}
          <path d="M139 174L366 150 371 164 228 195 141 189Z" fill="#171a1e" strokeWidth="2.2" />
          <path d="M151 178L345 155M244 191L362 163" fill="none" stroke="#81888d" strokeWidth="1.3" />
          <path d="M237 205L381 187 397 204 244 214ZM242 212L373 234 374 241 245 223Z" fill="#15191d" strokeWidth="2.5" />
          <path d="M245 210L375 195M261 218L357 235" fill="none" stroke="#afb5b7" strokeWidth="1.2" />
          <path d="M58 225Q63 218 77 214L238 166Q294 149 346 140L458 120 535 118 589 129 623 183 496 234 367 237 332 223 317 193 274 179 186 199 100 235 69 239Q51 237 58 225Z" fill="#dce0e1" strokeWidth="3" />
          <path d="M65 225Q130 208 229 177L338 148 469 129 470 139 356 157 219 190 83 232 62 233Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.8" />
          <path d="M108 226L227 192 279 182 317 193 334 222 367 237 418 235 395 219 363 181 351 163 322 165 255 180 179 201Z" fill="#252a30" strokeWidth="1.9" />
          <path d="M71 224L187 187M329 148L439 131" fill="none" stroke="#f6f7f7" strokeWidth="2" />
          <path d="M75 227L100 224M115 215L141 207" fill="none" stroke="#15171b" strokeWidth="1.5" />
          <path d="M346 142L354 195 388 225 423 227 433 151 421 127Z" fill="url(#standings-engrave)" strokeWidth="1.7" />
          <path d="M359 150L367 186 384 199 400 196 394 147Z" fill="#15191e" strokeWidth="2.3" />
          <path d="M370 151L377 183 391 191" fill="none" stroke="#a9b0b4" strokeWidth="1.2" />
          {/* Driver, roll hoop and cockpit */}
          <path d="M448 127Q461 111 492 105L593 91 632 119 596 151 491 158Z" fill="#101318" strokeWidth="2.9" />
          <path d="M502 115Q498 101 502 88Q505 67 526 61Q547 55 561 70Q572 82 570 100L565 116 553 124 520 124Z" fill="#e4e7e7" strokeWidth="2.7" />
          <path d="M504 85Q529 78 559 85L565 96Q531 90 503 101Z" fill="#12151a" strokeWidth="2" />
          <path d="M503 88Q526 81 544 85L534 94 506 97Z" fill="#59636b" strokeWidth="1.2" />
          <path d="M510 75Q534 60 558 76L563 83Q538 74 506 83Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.4" />
          <path d="M505 105L530 98 558 100 550 114 520 119Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.8" />
          <path d="M528 65L535 78M547 68L553 79" stroke="#15171b" strokeWidth="1.7" />
          <path d="M567 77Q581 77 585 92L589 113 573 117Z" fill="#24292e" strokeWidth="2" />
          <path d="M439 121L440 107 456 99 467 103 464 127Z" fill="#15171b" strokeWidth="2" />
          <path d="M445 110L460 104" stroke="#b7bdc0" strokeWidth="1.5" />
          <path d="M460 125L454 100Q449 80 464 70Q482 57 512 56L564 57Q588 57 604 78L620 109" fill="none" stroke="#101318" strokeWidth="9.5" />
          <path d="M456 101Q451 80 468 69Q488 57 516 58L565 59Q585 59 600 79" fill="none" stroke="#989fa4" strokeWidth="1.65" />
          <path d="M461 72L491 121" fill="none" stroke="#111419" strokeWidth="8" />
          <path d="M462 73L490 119" fill="none" stroke="#a7adb1" strokeWidth="1.3" />
          <path d="M596 108L606 55Q608 37 621 31L657 29Q676 30 685 44L708 88 669 112Z" fill="#20242a" strokeWidth="3" />
          <path d="M611 57Q614 37 625 36L650 34 659 43 655 67 611 73Z" fill="#0a0d11" strokeWidth="2" />
          <path d="M614 58L621 41 647 39 654 44 650 60 626 67Z" fill="url(#standings-mesh)" stroke="#767e84" strokeWidth="1" />
          <path d="M614 35L655 31Q674 31 686 52L700 77 690 78 667 45 655 39 614 43Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.8" />
          <path d="M635 29L642 19 655 19 661 28Z" fill="#181c20" strokeWidth="2" />
          <path d="M645 18V9M650 18V13" stroke="#15171b" strokeWidth="1.6" />
          <path d="M623 28L628 22M630 26L635 21" strokeWidth="1.3" />
          {/* Engine cover and fin */}
          <path d="M569 123L613 88 663 44Q675 40 696 48L793 76 880 102 977 128 1032 165 1044 225 906 261 712 263 575 219Z" fill="#dfe3e4" strokeWidth="3" />
          <path d="M669 50L705 49 902 88 938 107 945 126 868 110 776 82Z" fill="#e4e7e7" strokeWidth="2.5" />
          <path d="M706 54L894 91 924 106 855 97Z" fill="url(#standings-engrave)" stroke="none" />
          <path d="M659 49Q732 72 817 101L947 138 991 161 903 150 713 98 643 83Z" fill="#1b1f24" strokeWidth="2.3" />
          <path d="M661 55Q771 96 885 124L951 144 914 144 780 110 660 67Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.65" />
          <path d="M707 90L796 118 878 135 923 149 853 146 727 111Z" fill="url(#standings-engrave)" strokeWidth="1.45" />
          <path d="M661 80Q706 105 760 121L847 143 790 146 692 124 628 99Z" fill="#747c82" strokeWidth="1.8" />
          <path d="M674 87L746 118 812 136" fill="none" stroke="#e0e3e4" strokeWidth="1.5" />
          {/* Flow vanes */}
          <path d="M337 202L359 230 409 252 441 247 438 269 362 267 330 247Z" fill="#161a1f" strokeWidth="2.3" />
          <path d="M335 219L356 243 383 251 362 252 340 243ZM350 211L371 237 412 250 396 253 366 246Z" fill="#aeb5b9" strokeWidth="1.6" />
          <path d="M382 225Q390 202 404 186L434 162 454 163 453 216 427 246Z" fill="#24292e" strokeWidth="2.4" />
          <path d="M397 222L432 174 443 173 415 227Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.6" />
          <path d="M407 231L446 181M414 238L449 195M423 242L450 208" fill="none" stroke="#7e868c" strokeWidth="1.15" />
          {/* Sidepod and undercut */}
          <path d="M426 141Q453 123 500 121L568 116Q620 109 675 124L770 138Q850 149 922 155L980 174 982 216 912 249 808 264 565 269 477 250 439 222 424 187Z" fill="#1b1f24" strokeWidth="3" />
          <path d="M429 145Q454 126 504 125L575 119 632 123Q607 133 590 151L573 176 510 199 450 192 429 172Z" fill="#dfe3e4" strokeWidth="2.1" />
          <path d="M431 144Q467 126 505 126L568 121 614 125 584 136 493 139 444 154Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.7" />
          <path d="M446 153Q465 139 508 139L567 139 554 165 527 181 470 185 449 176Z" fill="#0b0e12" strokeWidth="2.3" />
          <path d="M454 155L475 145 556 144 550 157 526 172 469 177 456 170Z" fill="url(#standings-mesh)" stroke="#333941" strokeWidth="1.4" />
          <path d="M448 173L467 182 526 179 550 166" fill="none" stroke="#929a9f" strokeWidth="1.4" />
          <path d="M441 189Q481 205 524 187L577 165 616 140 698 133 847 155 931 165 929 193Q902 218 850 233L760 246 605 244 504 229 455 211Z" fill="#21262c" strokeWidth="2" />
          <path d="M599 146Q662 132 749 147L883 165 859 178 766 174 680 164 612 168 574 190 536 204 507 203Z" fill="url(#standings-carbon)" strokeWidth="1.4" />
          <path d="M479 213Q544 217 601 183Q642 157 712 164L829 177 889 168 927 174 916 189 879 198 819 197 714 180 645 179 589 210 536 224Z" fill="#171b20" strokeWidth="1.5" />
          <path d="M445 199Q504 227 557 202L594 182 566 209 518 230 470 219Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.5" />
          <path d="M462 214Q544 253 625 244L743 239Q845 233 918 197L911 217Q831 255 723 259L581 260 498 243 462 226Z" fill="#d7dcde" strokeWidth="2" />
          <path d="M467 225Q535 254 624 251L748 244Q845 237 917 204L911 216Q822 253 735 255L610 261 535 251Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.7" />
          <path d="M490 237Q550 265 630 263L752 258 842 245 883 232 852 252 761 264 615 268 521 257Z" fill="url(#standings-carbon)" strokeWidth="1.4" />
          <path d="M777 152L845 159 902 172 882 182 812 178 778 166Z" fill="url(#standings-engrave)" strokeWidth="1.5" />
          <path d="M804 149L840 153 852 156 831 157Z" fill="#d9dddf" strokeWidth="1.2" />
          <path d="M821 185L881 183 909 174M833 191L880 190 903 183M849 196L881 195 899 190" fill="none" stroke="#828a90" strokeWidth="1.15" />
          <path d="M352 268L467 269 607 274 727 271 876 259 898 267 830 276 598 279 399 276Z" fill="#0d1014" strokeWidth="2.2" />
          <path d="M349 269L453 271 605 275 725 273 848 264" fill="none" stroke="#7e878d" strokeWidth="1.5" />
          <path d="M376 277L827 279" stroke="#e0e3e4" strokeWidth="1.1" />
          <path d="M817 259L858 249 889 246 872 260 846 265Z" fill="#454b50" strokeWidth="1.6" />
          <path d="M866 238L886 230 897 236 885 243 862 249Z" fill="#101317" strokeWidth="1.7" />
          {/* Mirrors, aerials, seams and fasteners */}
          <path d="M409 136L395 106 406 103 425 132" fill="#15181c" strokeWidth="2" />
          <path d="M380 98Q379 94 384 93L410 93Q416 93 416 100L412 109 384 108 379 103Z" fill="#1c2126" strokeWidth="2.2" />
          <path d="M382 98L411 97 411 103 382 104Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.1" />
          <path d="M408 108L398 106M404 125L399 111" stroke="#aeb4b8" strokeWidth="1.2" />
          <path d="M358 137L354 111M363 136L365 116" fill="none" strokeWidth="1.35" />
          <path d="M433 148L421 148 413 158M409 166L405 182M503 123L500 132M584 117L598 129M704 126L718 135M766 138L781 145" fill="none" strokeWidth="1.4" />
          <path d="M749 132L758 143M757 133L767 144M765 134L775 145M773 135L783 146M781 137L791 148M789 138L799 149" fill="none" strokeWidth="2.3" />
          <g fill="#b1b7ba" strokeWidth="1">
            <circle cx="426" cy="140" r="2.2" />
            <circle cx="444" cy="135" r="2" />
            <circle cx="456" cy="189" r="2" />
            <circle cx="474" cy="198" r="1.8" />
            <circle cx="491" cy="204" r="1.8" />
            <circle cx="523" cy="213" r="1.8" />
            <circle cx="610" cy="139" r="2" />
            <circle cx="645" cy="132" r="1.9" />
            <circle cx="740" cy="145" r="1.7" />
            <circle cx="853" cy="165" r="1.8" />
            <circle cx="1163" cy="119" r="2" />
            <circle cx="23" cy="275" r="1.6" />
          </g>
        </g>
        <symbol id={HELMET} viewBox="0 0 112 92">
          <g transform="translate(116 0) scale(-1 1)" stroke="#15171b" strokeLinejoin="round" strokeLinecap="round">
            <path d="M13 55Q12 36 23 23Q37 6 60 6Q83 6 97 23Q107 36 105 55L101 72 92 79 70 83 57 87 16 83 6 75 7 65Z" fill="#e8ebeb" strokeWidth="2.5" />
            <path d="M22 25Q43 11 62 12Q85 13 98 33L100 40Q78 21 55 24L18 35Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.7" />
            <path d="M34 16Q60 6 78 15L88 23Q66 14 43 24L24 30Z" fill="#171a1f" strokeWidth="1.1" />
            <path d="M17 36Q39 29 66 30L76 36 69 50Q65 55 54 55L13 58 12 51Z" fill="#15191e" strokeWidth="2.2" />
            <path d="M18 39L60 34 65 38 58 48 14 53Z" fill="#4c555d" strokeWidth="1" />
            <path d="M20 39L53 35M17 43L37 40" fill="none" stroke="#c6cccf" strokeWidth="1.3" />
            <path d="M68 32Q85 33 101 45L102 56 91 52 80 45 68 45Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.5" />
            <path d="M15 58L53 55 67 51 79 46 85 52 66 61 52 63 10 67Z" fill="var(--paint, #A3A9B0)" strokeWidth="1.65" />
            <path d="M9 68L38 64 57 63 51 76 16 75 8 72Z" fill="#d5dadd" strokeWidth="1.4" />
            <path d="M59 64L82 52 100 57 98 69 85 75 66 77 54 75Z" fill="#1e2328" strokeWidth="1.8" />
            <path d="M66 65L84 56 94 60 90 67 74 72 62 72Z" fill="url(#standings-carbon)" strokeWidth="1.2" />
            <path d="M12 76L51 80 72 78 98 71 92 78 57 86 16 82Z" fill="#15191d" strokeWidth="1.4" />
            <circle cx="69" cy="41" r="6" fill="#e3e7e7" strokeWidth="1.8" />
            <circle cx="69" cy="41" r="2.5" fill="#15171b" strokeWidth="1" />
            <path d="M19 69L31 68M21 72L34 71M37 68L44 67" strokeWidth="1.5" />
            <path d="M90 24L84 26M93 28L88 30M96 32L91 34" strokeWidth="1.2" />
          </g>
        </symbol>
      </defs>
    </svg>
  );
}

/** A car from the side, facing left as it was drawn. Its wheels are the caller's to turn. */
export function SideCar({ front, back }: { front?: string; back?: string }) {
  const wheels = [
    { ...CAR.front, part: front },
    { ...CAR.back, part: back },
  ];
  return (
    <>
      <use href={`#${BODY}`} />
      {wheels.map(({ x, y, scale, part }) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${scale})`}>
          <use data-s={part} href={`#${WHEEL}`} />
        </g>
      ))}
    </>
  );
}

/** A team's car in the list, its nose to the right. */
export function TeamCar({ colour, className }: { colour: string; className?: string }) {
  return (
    <svg viewBox={`0 0 ${CAR.width} ${CAR.height}`} aria-hidden="true" className={className} style={paint(colour)}>
      <g transform={`translate(${CAR.width} 0) scale(-1 1)`}>
        <SideCar />
      </g>
    </svg>
  );
}

/** A driver's helmet in his team's colour, or the page's own (--paint). */
export function Helmet({ colour, className }: { colour?: string; className?: string }) {
  return (
    <svg viewBox="0 0 112 92" aria-hidden="true" className={className} style={paint(colour)}>
      <use href={`#${HELMET}`} />
    </svg>
  );
}
