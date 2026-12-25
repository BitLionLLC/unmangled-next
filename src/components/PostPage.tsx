import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { type PostInfo, postList, postPath, type PostSlug } from "@/config/posts";
import { site } from "@/config/site";
import { toolPath, tools } from "@/config/tools";
import { breadcrumbs, cardUrl, organization, pageMetadata } from "@/lib/seo";
import { Breadcrumbs, JsonLd } from "./Seo";

const find = (slug: PostSlug): PostInfo => postList.find((post) => post.slug === slug)!;
const trail = [{ name: "Home", path: "/" }, { name: "Blog", path: "/blog" }];

export function postMetadata(slug: PostSlug): Metadata {
  const { title, metaTitle = title, description, published, updated } = find(slug);
  return pageMetadata({ title: metaTitle, description, path: postPath(slug), card: `blog-${slug}`, published, updated });
}

export function PostDate({ date }: { date: string }) {
  const text = new Date(date).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
  return <time dateTime={date}>{text}</time>;
}

/** Articles that share a tool come first, then the newest. */
function related(post: PostInfo) {
  const shared = (other: PostInfo) => other.tools.filter((tool) => post.tools.includes(tool)).length;
  return postList.filter((other) => other !== post).sort((a, b) => shared(b) - shared(a)).slice(0, 3);
}

/** The layout every article shares. */
export function PostPage({ slug, children }: { slug: PostSlug; children: ReactNode }) {
  const post = find(slug);
  const url = `${site.url}${postPath(slug)}`;
  const structured = [
    {
      "@type": "BlogPosting",
      headline: post.title,
      description: post.description,
      image: cardUrl(`blog-${slug}`),
      datePublished: post.published,
      dateModified: post.updated ?? post.published,
      author: organization,
      publisher: organization,
      mainEntityOfPage: url,
      inLanguage: "en",
    },
    breadcrumbs([...trail, { name: post.title, path: postPath(slug) }]),
  ];
  return (
    <>
      <JsonLd data={structured} />
      <Breadcrumbs trail={trail} />
      <article className="article">
        <h1 className="text-3xl sm:text-4xl">{post.title}</h1>
        <p className="text-quiet">
          {post.updated ? <>Updated <PostDate date={post.updated} /></> : <PostDate date={post.published} />}
        </p>
        {children}
        <h2>Fix it in your browser</h2>
        <p>These tools run on your device. Your file isn’t uploaded, and checking it is free.</p>
        <ul>
          {post.tools.map((id) => (
            <li key={id}><Link href={toolPath(id)}>{tools[id].short}</Link>: {tools[id].summary}</li>
          ))}
        </ul>
        <h2>Keep reading</h2>
        <ul>
          {related(post).map((other) => (
            <li key={other.slug}><Link href={postPath(other.slug)}>{other.title}</Link></li>
          ))}
        </ul>
      </article>
    </>
  );
}

/** A table that scrolls sideways on a small screen. The first column names each row. */
export function Facts({ label, head, rows }: { label: string; head: string[]; rows: ReactNode[][] }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="my-4 overflow-x-auto">
      <table className="facts">
        <thead>
          <tr>{head.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(([first, ...rest], i) => (
            <tr key={i}>
              <th scope="row">{first}</th>
              {rest.map((cell, j) => <td key={j}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
