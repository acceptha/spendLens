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
      // Tremor v3 테마 토큰. 없으면 차트 축 라벨·도넛 중앙 금액 등이
      // (dark:)fill-dark-tremor-content 클래스가 생성되지 않아 검은 글자로 묻힌다.
      // 앱 배경(zinc-950)에 맞춰 zinc 계열 사용.
      colors: {
        // ── 앱 UI Semantic 토큰 ─────────────────────────────────────────
        // 화면·컴포넌트는 원시 팔레트(zinc-400 등) 대신 아래 용도 이름만 쓴다.
        // 값을 바꾸려면 여기 한 곳만 고친다. 규칙은 루트 CLAUDE.md §10.
        primary: {
          DEFAULT: colors.blue[600], // 주요 액션(버튼)
          strong: colors.blue[700], // 눌림·강조
          label: colors.blue[400], // 어두운 배경 위 강조 글자(선택된 항목)
        },
        label: {
          DEFAULT: colors.zinc[100], // 본문
          strong: colors.white, // 제목·hover·채운 버튼 위 글자
          neutral: colors.zinc[300], // 금액·목록 값
          alt: colors.zinc[400], // 보조 설명·메타 (어두운 배경에서 AA 4.5:1 이상)
        },
        surface: {
          DEFAULT: colors.zinc[950], // 페이지 배경
          raised: colors.zinc[900], // 입력창·드롭다운
          hover: colors.zinc[800], // hover·선택된 메뉴·태그·진행바 트랙
        },
        line: {
          DEFAULT: colors.zinc[800], // 카드·구분선
          strong: colors.zinc[700], // 입력창 테두리
          emphasis: colors.zinc[600], // hover·보조 버튼 테두리
        },
        negative: {
          DEFAULT: colors.red[400], // 오류 문구
          fill: colors.red[500], // 진행바
          line: colors.red[700],
          surface: colors.red[900], // 박스·배지 배경 (투명도와 함께)
          on: colors.red[200], // surface 위 글자
        },
        cautionary: {
          DEFAULT: colors.amber[300],
          fill: colors.amber[500],
          surface: colors.amber[900],
          on: colors.amber[200],
        },
        positive: {
          DEFAULT: colors.emerald[300], // 완료·감소
          fill: colors.emerald[500],
        },
        info: {
          line: colors.blue[800],
          surface: colors.blue[950],
          on: colors.blue[100],
        },
        tremor: {
          brand: {
            faint: colors.blue[50],
            muted: colors.blue[200],
            subtle: colors.blue[400],
            DEFAULT: colors.blue[500],
            emphasis: colors.blue[700],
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
        "tremor-small": "0.375rem",
        "tremor-default": "0.5rem",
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
