/** @type {import('tailwindcss').Config} */
export default {
  // a tap must not leave the element under the finger looking selected
  future: { hoverOnlyWhenSupported: true },
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Subject theme (see [data-theme] in index.css)
        theme: {
          DEFAULT: "rgb(var(--theme) / <alpha-value>)",
          deep: "rgb(var(--theme-deep) / <alpha-value>)",
          soft: "rgb(var(--theme-soft) / <alpha-value>)",
          mark: "rgb(var(--theme-mark) / <alpha-value>)",
        },
        navy: "#0f172a",
        ink: "#334155",
        muted: "#64748b",
        line: "#e2e8f0",
      },
      boxShadow: {
        card: "0 1px 3px rgba(15, 23, 42, 0.06), 0 1px 2px rgba(15, 23, 42, 0.04)",
      },
    },
  },
  plugins: [
    // phones held sideways: very little height for headers and bars. (Not a
    // `screens` entry: a raw query there disables every min-[…] variant.)
    ({ addVariant }) => addVariant("short", "@media (max-height: 480px)"),
  ],
};
