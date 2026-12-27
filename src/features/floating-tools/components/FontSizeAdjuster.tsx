import { useState, useEffect } from "react";
import { Slider } from "@components/ui/slider";
import { Button } from "@components/ui/button";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@components/ui/popover";
import {
  applyFontScale,
  FONT_SIZE_DEFAULT,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  readStoredFontScale,
} from "../fontSize";

export default function FontSizeAdjuster() {
  const [fontsize, setFontsize] = useState(FONT_SIZE_DEFAULT);
  const [hydrated, setHydrated] = useState(false);
  const [isSpinning, setIsSpinning] = useState(false);

  // 首屏字号已由 BaseLayout 的内联脚本在绘制前设置，这里只负责同步滑块状态
  useEffect(() => {
    setFontsize(readStoredFontScale());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;

    const timer = setTimeout(() => {
      applyFontScale(fontsize);
    }, 100);

    return () => clearTimeout(timer);
  }, [fontsize, hydrated]);

  function handleTriggerSpin() {
    if (isSpinning) return;
    setIsSpinning((prev) => !prev);
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          onClick={handleTriggerSpin}
          onAnimationEnd={() => setIsSpinning(false)}
          className="h-11 w-11 rounded-full shadow-md border border-input bg-background transition-all duration-200 hover:scale-115 active:scale-85 text-foreground hover:bg-accent relative overflow-hidden group"
        >
          <span
            className={`absolute inset-0 bg-[conic-gradient(from_0deg,transparent_30%,#3b82f6_70%,#a855f7_100%)] z-0 transition-opacity duration-300 
              ${isSpinning ? "opacity-100 animate-[spin_0.3s_linear_infinite]" : "opacity-0 group-hover:opacity-90 animate-[spin_3s_linear_infinite]"}`}
          />

          <span className="absolute inset-px bg-background/80 backdrop-blur-md rounded-full z-10" />

          <span
            className={`relative z-10 block
              ${isSpinning ? "animate-[spin_0.5s_ease-out_1] scale-125 transition-transform duration-200" : ""}`}
          >
            A
          </span>
        </Button>
      </PopoverTrigger>

      <PopoverContent
        side="left"
        align="center"
        sideOffset={10}
        className="z-[80] w-52 p-0 bg-popover/80 backdrop-blur-md text-popover-foreground shadow-xl border border-input rounded-xl transition-all"
      >
        <div className="flex justify-between items-center px-4 py-2.5 border-b border-border/40 bg-muted/20">
          <span className="text-xs font-medium text-muted-foreground">
            字号
          </span>
          <span className="bg-accent px-1.5 py-0.5 rounded font-mono text-[11px] text-foreground shadow-sm">
            {fontsize}%
          </span>
        </div>

        <div className="p-4 bg-muted/10">
          <Slider
            min={FONT_SIZE_MIN}
            max={FONT_SIZE_MAX}
            step={1}
            onValueChange={(val) => setFontsize(val[0])}
            value={[fontsize]}
            className="cursor-pointer py-1"
          />

          <div className="flex justify-between text-[10px] text-muted-foreground/60 mt-2 font-sans px-0.5">
            <span>缩小</span>
            <span>放大</span>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
