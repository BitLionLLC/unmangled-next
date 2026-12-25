"use client";

/** Shown if the page itself breaks. Deliberately reports nothing: an error could quote file data. */
export default function ErrorPage({ reset }: { reset(): void }) {
  return (
    <div className="article">
      <h1 className="text-3xl">This page stopped working</h1>
      <p>Your original file hasn’t been changed. Try again, or reload the page and choose your file once more.</p>
      <button type="button" className="btn btn-main" onClick={reset}>Try again</button>
    </div>
  );
}
