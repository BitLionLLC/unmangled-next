import Link from "next/link";
import { PostDate } from "@/components/PostPage";
import { Breadcrumbs, JsonLd } from "@/components/Seo";
import { postList, postPath } from "@/config/posts";
import { site } from "@/config/site";
import { breadcrumbs, organization, pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Blog: plain answers about broken data files",
  description:
    "Why Excel changes your data, what JSON errors mean, how EDI documents fit together, and how to fix each problem, in plain English.",
  path: "/blog",
  card: "blog",
});

const home = { name: "Home", path: "/" };
const structured = [
  {
    "@type": "Blog",
    name: `${site.name} blog`,
    url: `${site.url}/blog`,
    publisher: organization,
    blogPost: postList.map(({ slug, title, published }) => ({
      "@type": "BlogPosting", headline: title, url: `${site.url}${postPath(slug)}`, datePublished: published,
    })),
  },
  breadcrumbs([home, { name: "Blog", path: "/blog" }]),
];

export default function Page() {
  return (
    <>
      <JsonLd data={structured} />
      <Breadcrumbs trail={[home]} />
      <h1 className="text-3xl sm:text-4xl">Plain answers about broken data files</h1>
      <p className="mt-3 mb-8 max-w-[60ch] text-lg text-quiet">
        Why files go wrong, and how to put them right, with or without our tools. Also available as a{" "}
        <a href="/blog/feed.xml">feed</a>.
      </p>
      <ul className="divide-y divide-rule rounded-lg border border-edge bg-sheet">
        {postList.map(({ slug, title, description, published }) => (
          <li key={slug} className="relative px-5 py-5 hover:bg-now-bg sm:px-6">
            <h2 className="text-xl"><Link href={postPath(slug)} className="after:absolute after:inset-0">{title}</Link></h2>
            <p className="mt-1 max-w-[68ch] text-quiet">{description}</p>
            <p className="mt-1 text-quiet"><PostDate date={published} /></p>
          </li>
        ))}
      </ul>
    </>
  );
}
