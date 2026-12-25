import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { cards } from "@/config/cards";
import { site } from "@/config/site";
import { cardSize } from "@/lib/seo";

/**
 * Draws the picture shown when a page is shared. A route with .png in its name, and not
 * opengraph-image.tsx, because the static build would save that without an ending and the
 * web host would then send it with the wrong type.
 */
export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(cards).map((name) => ({ file: `${name}.png` }));

const font = (family: string, weight: number) =>
  readFile(join(process.cwd(), `node_modules/@fontsource/${family}/files/${family}-latin-${weight}-normal.woff`));

export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const card = cards[(await params).file.replace(/\.png$/, "")];
  if (!card) return new Response(null, { status: 404 });
  const [bold, mono, logo] = await Promise.all([
    font("atkinson-hyperlegible-next", 700),
    font("atkinson-hyperlegible-mono", 400),
    readFile(join(process.cwd(), "public/logo-header.png"), "base64"),
  ]);
  const longest = Math.max(card.was.length, card.now.length);
  const value = { display: "flex", padding: "6px 20px", borderRadius: 8, fontFamily: "Mono", fontSize: longest > 20 ? 48 : 60 };
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between",
          padding: "56px 72px", background: "#f3f7f3", color: "#16231b", fontFamily: "Next",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 40 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- drawn into the picture, not shown in a page. */}
          <img src={`data:image/png;base64,${logo}`} alt="" width={85} height={68} />
          {site.name}
        </div>
        <div style={{ display: "flex", fontSize: card.title.length > 44 ? 64 : 80, lineHeight: 1.1, letterSpacing: "-0.01em" }}>{card.title}</div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 14 }}>
          <div style={{ ...value, background: "#fcebe8", color: "#9c2116", textDecoration: "line-through" }}>{card.was}</div>
          <div style={{ ...value, background: "#ddf2e4", color: "#0b5d3b" }}>{card.now}</div>
        </div>
      </div>
    ),
    {
      ...cardSize,
      fonts: [
        { name: "Next", data: bold, weight: 700 },
        { name: "Mono", data: mono, weight: 400 },
      ],
    },
  );
}
