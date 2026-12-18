import phone from "./assets/copper-phone.webp";
import phoneSmall from "./assets/copper-phone-sm.webp";
import rabbit from "./assets/rabbit-express.webp";
import rabbitSmall from "./assets/rabbit-express-sm.webp";
import vinyl from "./assets/side-b.webp";
import vinylSmall from "./assets/side-b-sm.webp";
import wave from "./assets/wave-fm.webp";
import waveSmall from "./assets/wave-fm-sm.webp";

const square = {
  width: 512,
  height: 512,
  sizes: "(max-width: 680px) min(44vw, 186px), clamp(186px, 15.5vw, 264px)",
};
const landscape = {
  width: 672,
  height: 448,
  sizes: "(max-width: 680px) min(56vw, 236px), clamp(236px, 20vw, 336px)",
};

// Both entry points use the same versioned assets and reserve space before decoding.
export const galleryPrints = {
  wave: { ...square, src: wave, srcSet: `${waveSmall} 512w, ${wave} 768w` },
  vinyl: { ...square, src: vinyl, srcSet: `${vinylSmall} 512w, ${vinyl} 768w` },
  rabbit: { ...landscape, src: rabbit, srcSet: `${rabbitSmall} 672w, ${rabbit} 1008w` },
  phone: { ...landscape, src: phone, srcSet: `${phoneSmall} 672w, ${phone} 1008w` },
};

// The gallery and node demo share the same decoded photos.
export const photos = {
  flower: "/website/previews/poppy.jpg",
  mountain: "/website/previews/alps.jpg",
  bloom: "/website/previews/bloom.jpg",
  moon: "/website/previews/lunar-night.jpg",
  moonrise: "/website/previews/after-hours.jpg",
  grain: "/website/previews/lunar-grain.jpg",
  streetPoster: "/website/previews/street-poster.jpg",
  toteBag: "/website/previews/tote-bag.jpg",
} as const;
