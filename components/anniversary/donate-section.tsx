import { AnniversaryCard } from "@/components/anniversary/anniversary-card"

// 外部クラウドファンディングの URL（null にすると Coming Soon を表示）
const DONATE_URL: string | null = "https://camp-fire.jp/projects/989859/view"
const WIDGET_URL = "https://camp-fire.jp/projects/989859/widget"

export function DonateSection() {
  return (
    <div className="max-w-3xl mx-auto">
      <AnniversaryCard>
        {DONATE_URL ? (
          <>
            <p className="text-sm md:text-base leading-relaxed md:leading-loose text-white text-left mb-8">
              IK ALUMNI CGT設立5周年を記念し、カラーガードのみのホール開催という異例の試みに挑戦します。照明・演出にこだわり、これまで体験したことのないようなコンサートを実現したいです。
            </p>
            <div className="flex justify-center mb-8">
              <iframe
                title="周年記念クラウドファンディングのウィジェット"
                src={WIDGET_URL}
                width={245}
                height={365}
                frameBorder={0}
                scrolling="no"
                loading="lazy"
                className="max-w-full"
              />
            </div>
            <a
              href={DONATE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block text-base md:text-lg tracking-widest text-white border border-[#c9a227] rounded-full px-10 py-4 hover:bg-white/10 transition-colors"
            >
              支援する
            </a>
          </>
        ) : (
          <p
            className="text-2xl md:text-4xl font-bold tracking-widest text-white py-8"
            style={{ fontFamily: "var(--font-academy)" }}
          >
            Coming Soon
          </p>
        )}
      </AnniversaryCard>
    </div>
  )
}
