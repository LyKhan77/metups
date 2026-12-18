import { loadFont } from "@remotion/fonts";
import { staticFile } from "remotion";

// Font yang sama dengan aplikasi (frontend/public/fonts). loadFont menahan render sampai font siap, jadi tak ada bingkai dengan font cadangan.
void loadFont({ family: "Inter Tight", url: staticFile("fonts/InterTight-Variable.woff2"), weight: "100 900" });
void loadFont({ family: "Instrument Serif", url: staticFile("fonts/InstrumentSerif-Regular.woff2") });
