// The three art directions use the moon image and palettes from the poster demo.
export function MoonPosters() {
  return (
    <div aria-hidden="true" className="relative aspect-[2.12] w-full select-none font-sans leading-none">
      <div className="absolute top-[13%] left-[5%] w-[31%] -rotate-12 rounded-[1.2cqw] bg-[#FFF1DA] p-[1.6cqw] text-[#211B19] shadow-2xl">
        <div className="flex justify-between text-[1.15cqw] font-bold tracking-[0.15em]">
          <span>LUNAR PASS</span>
          <span>NO. 07</span>
        </div>
        <div className="my-[1.5cqw] overflow-hidden rounded-[0.5cqw] bg-[#FFB685]">
          <img
            alt=""
            src="/moon-preview.jpg"
            decoding="async"
            className="aspect-[1.35] w-full object-cover mix-blend-multiply grayscale"
          />
        </div>
        <div className="text-[3.6cqw] font-black tracking-[-0.08em]">月球漫游</div>
        <div className="mt-[1.3cqw] border-t border-dashed pt-[1cqw] text-[1.5cqw] font-bold">
          12.19 &nbsp; / &nbsp; 19:30
        </div>
        <div className="mt-[1.1cqw] h-[1.1cqw] bg-[#FF7749]" />
      </div>
      <div className="absolute top-[12%] right-[5%] flex aspect-[3/4] w-[31%] rotate-12 overflow-hidden rounded-[1.2cqw] border border-white/20 bg-[#102320] text-[#6EE7D8] shadow-2xl">
        <img alt="" src="/moon-preview.jpg" decoding="async" className="w-[66%] object-cover hue-rotate-[-65deg]" />
        <div className="flex flex-1 flex-col items-center justify-between py-[2cqw]">
          <span className="text-[1.5cqw] tracking-widest">07</span>
          <span className="text-[4.8cqw] font-semibold tracking-[0.1em] [writing-mode:vertical-rl]">
            月球漫游
          </span>
          <span className="text-[1.3cqw]">12 / 19</span>
        </div>
      </div>
      <div className="absolute top-[2%] left-1/2 aspect-[3/4] w-[34%] -translate-x-1/2 overflow-hidden rounded-[1.3cqw] border border-white/30 bg-[#12162E] text-center text-[#F5F7FF] shadow-2xl">
        <img alt="" src="/moon-preview.jpg" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
        <div className="relative mt-[2.6cqw] text-[1.15cqw] tracking-[0.46em]">LUNAR VOYAGE</div>
        <div className="absolute inset-x-0 bottom-[3cqw]">
          <div className="text-[5.3cqw] font-semibold tracking-[0.14em]">月球漫游</div>
          <div className="mt-[1.7cqw] text-[1.2cqw] tracking-[0.18em]">
            12.19 &nbsp; 19:30 &nbsp; / &nbsp; 佘山天文台
          </div>
        </div>
      </div>
    </div>
  );
}
