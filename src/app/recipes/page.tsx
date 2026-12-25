import Link from "next/link";
import { Recipes } from "@/components/tool/Recipes";
import { limits } from "@/config/site";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Saved recipes: run the same file fixes again",
  description: "Save a series of file fixes as a recipe and run it on new files in your browser. Recipes match columns by name and stop when a file doesn’t fit.",
  path: "/recipes",
  card: "recipes",
});

export default function Page() {
  return (
    <>
      <h1 className="text-3xl sm:text-4xl">Saved recipes</h1>
      <p className="mt-3 mb-6 max-w-[60ch] text-lg text-quiet">
        Fix a file once, then run the same steps on the next one. Recipes are part of Pro and are stored with your license, so they’re there on your other devices.
      </p>
      <Recipes />
      <article className="article">
        <h2>How to make one</h2>
        <ol>
          <li>Open a file in any tool, such as <Link href="/remove-duplicate-rows-from-csv">Remove duplicate rows</Link>. Adjust the settings and download the result.</li>
          <li>Need another step? Pass the result on under <strong>Next step</strong>. For example, fix the dates, then split the file at 5,000 rows.</li>
          <li>After the last download, give the steps a name and choose <strong>Save recipe</strong>.</li>
        </ol>
        <h2>What happens when a file is different</h2>
        <ul>
          <li>Columns are found by name, so their order can change. If a column that a step needs is missing, that file is stopped and you see why.</li>
          <li>If a file raises a question the recipe doesn’t answer, such as a new column with unclear dates, it’s stopped instead of guessed at. The other files go on.</li>
          <li>Every file gets its own summary. Rows that a step takes out are saved in a separate file, as in the tools.</li>
        </ul>
        <h2>Limits</h2>
        <ul>
          <li>A recipe runs on up to {limits.batchFiles} files at once, one after another.</li>
          <li>Merging and comparing can’t be part of a recipe, because their choices depend on the exact files.</li>
          <li>Rows you picked by hand aren’t saved. The recipe uses the general rule, such as “keep the first”.</li>
          <li>A license holds up to {limits.recipes} recipes. To see them on another device, enter your license key there. They also run without a connection once this page has loaded.</li>
        </ul>
      </article>
    </>
  );
}
