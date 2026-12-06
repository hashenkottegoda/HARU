"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, ImageUp, LoaderCircle, Trash2 } from "lucide-react";
import { FormAlert } from "@/components/forms/FormAlert";
import { FormField } from "@/components/forms/FormField";
import { SubmitButton } from "@/components/forms/SubmitButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@haru/domain/action-result";
import { removeCookieTypeImage, uploadCookieTypeImage } from "../actions";
import { IMAGE_ACCEPT, IMAGE_MAX_BYTES } from "../image-type";
import { CookieTypeImage } from "./CookieTypeImage";

/** Upload, replace or remove a cookie type's optional image (D-43). */
export function CookieTypeImageForm({
  recipeId,
  image,
}: {
  recipeId: string;
  image: string | null;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [fieldError, setFieldError] = useState<string>();
  const [error, setError] = useState<{ message: string } | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  function finish(result: ActionResult<unknown>, done: string) {
    if (result.ok) {
      if (input.current) input.current.value = "";
      setStatus(done);
      router.refresh();
      return;
    }
    const message = result.fieldErrors?.image?.[0];
    if (message) {
      setFieldError(message);
      input.current?.focus();
    } else {
      setError({ message: result.message });
    }
  }

  function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setStatus(null);
    const file = input.current?.files?.[0];
    // Quick checks for a clear message; the server checks the bytes again.
    const problem = !file
      ? "Choose an image to upload."
      : !IMAGE_ACCEPT.split(",").includes(file.type)
        ? "Upload a JPG, PNG or WebP image."
        : file.size > IMAGE_MAX_BYTES
          ? "The image must be 2 MB or smaller."
          : undefined;
    setFieldError(problem);
    if (problem || !file) {
      input.current?.focus();
      return;
    }
    const data = new FormData();
    data.set("recipeId", recipeId);
    data.set("image", file);
    startTransition(async () => finish(await uploadCookieTypeImage(data), "Image saved."));
  }

  function remove() {
    setError(null);
    setStatus(null);
    setFieldError(undefined);
    startTransition(async () =>
      finish(await removeCookieTypeImage({ recipeId }), "Image removed."),
    );
  }

  return (
    <form
      aria-label="Cookie type image"
      onSubmit={upload}
      noValidate
      className="flex flex-col gap-4"
    >
      {image && (
        <CookieTypeImage
          recipeId={recipeId}
          image={image}
          sizes="(min-width: 640px) 20rem, 100vw"
          className="w-full max-w-80"
        />
      )}
      <FormField
        id="cookie-type-image"
        label={image ? "Replace the image" : "Image"}
        optional
        description="A photo of the cookie: JPG, PNG or WebP, up to 2 MB."
        error={fieldError}
      >
        {(control) => (
          <Input
            {...control}
            ref={input}
            type="file"
            name="image"
            accept={IMAGE_ACCEPT}
            className="h-auto py-2"
          />
        )}
      </FormField>
      <FormAlert error={error} />
      {status && (
        <p role="status" className="flex items-center gap-2 font-semibold text-success">
          <CircleCheck aria-hidden="true" className="size-5 shrink-0" />
          {status}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={pending} pendingLabel="Uploading…" size="sm">
          <ImageUp aria-hidden="true" />
          Upload image
        </SubmitButton>
        {image && (
          <Button type="button" variant="destructive" size="sm" disabled={pending} onClick={remove}>
            {pending ? (
              <LoaderCircle aria-hidden="true" className="animate-spin" />
            ) : (
              <Trash2 aria-hidden="true" />
            )}
            Remove image
          </Button>
        )}
      </div>
    </form>
  );
}
