module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
    "./types/**/*.{js,ts,jsx,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        background: "#0b0d10",
        panel: "#12161b",
        primary: "#c5f36b",
        accent: "#a9df4f",
        muted: "#8b949e",
        card: "#171c22"
      },
      boxShadow: {
        glow: "0 0 25px rgba(197, 243, 107, 0.18)"
      },
      fontFamily: {
        sans: ["var(--font-sans)"]
      }
    }
  },
  plugins: []
};
