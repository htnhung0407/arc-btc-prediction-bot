/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ["Inter", "ui-sans-serif", "system-ui"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular"]
      },
      colors: {
        arc: {
          ink: "#07130f",
          panel: "#0c1713",
          line: "#1d3a31",
          green: "#37ff9b",
          red: "#ff4f6d",
          amber: "#ffd166",
          cyan: "#5ce1e6"
        }
      }
    }
  },
  plugins: []
};
