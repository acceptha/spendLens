import colors from "tailwindcss/colors";

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: [
    "./index.html",
    "./src/**/*.{ts,tsx}",
    "./node_modules/@tremor/**/*.{js,ts,jsx,tsx}",
  ],
  // Tremor가 fill-cyan-500 같은 클래스를 런타임에 생성하므로 Tailwind 정적 분석이
  // 못 잡음 → safelist로 차트 색이 purge되지 않게 한다.
  safelist: [
    {
      pattern:
        /^(bg|text|border|ring|stroke|fill)-(slate|gray|zinc|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(50|100|200|300|400|500|600|700|800|900|950)$/,
    },
  ],
  theme: {
    extend: {
      // 밝은 테마 하나만 쓴다 (index.html에 class="dark" 없음).
      // Tremor v3 테마 토큰 — 차트는 tremor.* (밝은 쪽)을 쓴다. dark-tremor.*는 쓰이지 않지만
      // Tremor가 클래스를 참조하므로 남겨 둔다.
      fontFamily: {
        sans: ['"Noto Sans KR"', "system-ui", "-apple-system", "sans-serif"],
      },
      colors: {
        // ── 앱 UI Semantic 토큰 ─────────────────────────────────────────
        // 화면·컴포넌트는 원시 팔레트(zinc-400 등) 대신 아래 용도 이름만 쓴다.
        // 값을 바꾸려면 여기 한 곳만 고친다. 규칙은 루트 CLAUDE.md §10.
primary: {
          DEFAULT: "#4B5BFF", // 주요 액션(버튼)·선택된 날짜
          strong: "#3A45C4", // 눌림·강조
          label: "#3A45C4", // 밝은 배경 위 강조 글자(선택된 항목·수입)
          on: colors.white, // primary로 채운 면 위 글자
          surface: "#EEF0FF", // 선택된 항목·수입의 옅은 배경
        },
        label: {
          DEFAULT: "#191F28", // 본문
          strong: "#0B1016", // 제목·hover
          neutral: "#333D4B", // 금액·목록 값
          alt: "#5F6B7A", // 보조 설명·메타 (페이지·카드 배경 모두에서 AA 4.5:1 이상)
        },
        surface: {
          DEFAULT: "#F3F5F9", // 페이지 배경
          raised: colors.white, // 카드·입력창·드롭다운
          hover: "#E9ECF2", // hover·선택된 메뉴·태그·진행바 트랙
        },
        line: {
          DEFAULT: "#E6E9EF", // 카드·구분선
          strong: "#D3D8E0", // 입력창 테두리
          emphasis: "#AEB6C2", // hover·보조 버튼 테두리
        },
        negative: {
          DEFAULT: colors.red[700], // 오류 문구
          fill: colors.red[500], // 진행바
          line: colors.red[300],
          surface: colors.red[100], // 박스·배지 배경 (투명도와 함께)
          on: colors.red[800], // surface 위 글자
        },
        cautionary: {
          DEFAULT: colors.amber[700],
          fill: colors.amber[500],
          surface: colors.amber[100],
          on: colors.amber[800],
        },
        positive: {
          DEFAULT: colors.emerald[700], // 완료·감소
          fill: colors.emerald[500],
        },
        info: {
          line: colors.blue[200],
          surface: colors.blue[50],
          on: colors.blue[900],
        },
        tremor: {
          brand: {
            faint: "#EEF0FF",
            muted: "#C9CEFF",
            subtle: "#8E99FF",
            DEFAULT: "#4B5BFF",
            emphasis: "#3A45C4",
            inverted: colors.white,
          },
          background: {
            muted: colors.zinc[50],
            subtle: colors.zinc[100],
            DEFAULT: colors.white,
            emphasis: colors.zinc[700],
          },
          border: { DEFAULT: colors.zinc[200] },
          ring: { DEFAULT: colors.zinc[200] },
          content: {
            subtle: colors.zinc[400],
            DEFAULT: colors.zinc[500],
            emphasis: colors.zinc[700],
            strong: colors.zinc[900],
            inverted: colors.white,
          },
        },
        "dark-tremor": {
          brand: {
            faint: "#0B1229",
            muted: colors.blue[950],
            subtle: colors.blue[800],
            DEFAULT: colors.blue[500],
            emphasis: colors.blue[400],
            inverted: colors.blue[950],
          },
          background: {
            muted: "#0c0c0e",
            subtle: colors.zinc[800],
            DEFAULT: colors.zinc[900],
            emphasis: colors.zinc[300],
          },
          border: { DEFAULT: colors.zinc[800] },
          ring: { DEFAULT: colors.zinc[800] },
          content: {
            subtle: colors.zinc[500],
            DEFAULT: colors.zinc[400],
            emphasis: colors.zinc[200],
            strong: colors.zinc[50],
            inverted: colors.zinc[950],
          },
        },
      },
      keyframes: {
        // 진행률을 알 수 없을 때의 로딩바 — 막대가 왼쪽에서 오른쪽으로 흐른다.
        indeterminate: {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(300%)" },
        },
      },
      animation: {
        indeterminate: "indeterminate 1.2s ease-in-out infinite",
      },
      boxShadow: {
        "tremor-input": "0 1px 2px 0 rgb(0 0 0 / 0.05)",
        "tremor-card": "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)",
        "tremor-dropdown": "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
        "dark-tremor-input": "0 1px 2px 0 rgb(0 0 0 / 0.05)",
        "dark-tremor-card": "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)",
        "dark-tremor-dropdown": "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
      },
      borderRadius: {
        DEFAULT: "0.75rem", // 버튼·입력창·칩
        lg: "1.25rem", // 카드
        "tremor-small": "0.75rem",
        "tremor-default": "1.25rem",
        "tremor-full": "9999px",
      },
      fontSize: {
        "tremor-label": ["0.75rem", { lineHeight: "1rem" }],
        "tremor-default": ["0.875rem", { lineHeight: "1.25rem" }],
        "tremor-title": ["1.125rem", { lineHeight: "1.75rem" }],
        "tremor-metric": ["1.875rem", { lineHeight: "2.25rem" }],
      },
    },
  },
  plugins: [],
};
