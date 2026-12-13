import { useEffect } from "react";
import MosaicHero from "./MosaicHero";
import Community from "./Community";
import Recruitment from "./Recruitment";
import Year from "./Year";
import "./FoundersHome.css";

export default function FoundersHome() {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="fh-root">
      <main>
        <MosaicHero />
        <Year />
        <Community />
        <Recruitment />
      </main>
    </div>
  );
}
