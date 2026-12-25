import assert from "node:assert/strict";
import * as path from "node:path";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { afterEach, describe, it } from "node:test";
import { executeImage } from "../src/execute-image.ts";

const workspaces: string[] = [];

async function workspace(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "omlx-media-test-"));
  workspaces.push(directory);

  return directory;
}

afterEach(async () => {
  await Promise.all(
    workspaces.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function rejectsWithCode<Result>(promise: Promise<Result>, code: string): Promise<void> {
  await assert.rejects(promise, (error: Error) => {
    return error instanceof Error && "code" in error && error.code === code;
  });
}

describe("executeImage", () => {
  it("discovers a generation model and saves base64 image data", async () => {
    const root = await workspace();
    const image = Buffer.from("generated-image");

    const fetchImplementation = async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);

      if (url.endsWith("/v1/models/status")) {
        return Response.json({
          models: [
            { id: "text-model", model_type: "llm", loaded: true },
            {
              id: "image-model",
              model_type: "image",
              loaded: true,
              capabilities: ["generation"],
              display_name: "Image Model",
              limits: { max_width: 2048 },
            },
          ],
        });
      }

      assert.match(url, /\/v1\/images\/generations$/);
      // SAFETY: The image client always supplies request headers for generation calls.
      // eslint-disable-next-line no-unsafe-optional-chaining -- Generation requests require headers.
      assert.equal((init?.headers as Record<string, string>).Authorization, "Bearer secret");
      assert.deepEqual(JSON.parse(String(init?.body)), {
        prompt: "a fox",
        model: "image-model",
        n: 1,
        response_format: "b64_json",
        size: "1024x1024",
        quality: "standard",
        style: "vivid",
      });

      return Response.json({ data: [{ b64_json: image.toString("base64") }] });
    };

    const result = await executeImage(
      { prompt: "a fox", size: "square", output: path.join(root, "art", "fox.png") },
      {
        environment: { OMLX_BASE_URL: "http://omlx.test", OMLX_API_KEY: "secret" },
        fetchImplementation,
      },
    );

    assert.deepEqual(result, {
      operation: "generate",
      model: "image-model",
      files: [path.join(root, "art", "fox.png")],
    });
    assert.deepEqual(await readFile(path.join(root, "art", "fox.png")), image);
  });

  it("infers editing from sources and sends data URIs", async () => {
    const root = await workspace();
    await writeFile(path.join(root, "source.png"), Buffer.from("source"));
    await writeFile(path.join(root, "mask.png"), Buffer.from("mask"));

    const fetchImplementation = async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);

      if (url.endsWith("/v1/models/status")) {
        return Response.json({
          models: [
            { id: "text-only", engine_type: "image", loaded: true, tasks: ["text-to-image"] },
            { id: "mage-flow", engine_type: "image", loaded: true },
            { id: "flux-klein-edit", engine_type: "image", loaded: true, tasks: ["edit"] },
          ],
        });
      }

      const body = JSON.parse(String(init?.body));
      assert.match(url, /\/v1\/images\/edits$/);
      assert.equal(body.model, "flux-klein-edit");
      assert.match(body.images[0].image_url, /^data:image\/png;base64,/);
      assert.match(body.mask.image_url, /^data:image\/png;base64,/);
      assert.equal(body.image_strength, 0.4);

      return Response.json({ data: [{ b64_json: Buffer.from("edited").toString("base64") }] });
    };

    const result = await executeImage(
      {
        prompt: "replace the background",
        sources: [path.join(root, "source.png")],
        mask: path.join(root, "mask.png"),
        strength: 0.4,
        output: path.join(root, "edited.png"),
      },
      {
        environment: { OMLX_BASE_URL: "http://omlx.test" },
        fetchImplementation,
      },
    );

    assert.equal(result.operation, "edit");
    assert.equal(result.model, "flux-klein-edit");
    assert.equal(await readFile(path.join(root, "edited.png"), "utf8"), "edited");
  });

  it("never edits with generation-only models and falls back to generic image metadata", async () => {
    const root = await workspace();
    await writeFile(path.join(root, "source.png"), Buffer.from("source"));
    const textOnly = { id: "text-only", engine_type: "image", loaded: true, tasks: ["generation"] };

    const edit = (models: unknown[], model?: string) =>
      executeImage(
        {
          prompt: "recolor",
          sources: [path.join(root, "source.png")],
          model,
          output: path.join(root, `edited-${models.length}-${model ?? "auto"}.png`),
        },
        {
          environment: { OMLX_BASE_URL: "http://omlx.test" },
          fetchImplementation: async (input: string | URL | Request, init?: RequestInit) => {
            if (String(input).endsWith("/v1/models/status")) return Response.json({ models });
            const body = JSON.parse(String(init?.body));

            return Response.json({
              data: [{ b64_json: Buffer.from(body.model).toString("base64") }],
            });
          },
        },
      );

    await rejectsWithCode(edit([textOnly]), "NO_CAPABLE_MODEL");
    await rejectsWithCode(edit([textOnly], "text-only"), "MODEL_CAPABILITY_MISMATCH");
    const generic = await edit([textOnly, { id: "generic", model_type: "image", loaded: true }]);
    assert.equal(generic.model, "generic");
  });

  it("uses an explicit model when model discovery is unavailable", async () => {
    const root = await workspace();

    const fetchImplementation = async (input: string | URL | Request) => {
      if (String(input).endsWith("/v1/models/status")) {
        return new Response("not found", { status: 404, statusText: "Not Found" });
      }

      return Response.json({ data: [{ b64_json: Buffer.from("image").toString("base64") }] });
    };

    const result = await executeImage(
      { prompt: "a fox", model: "known-image-model", output: path.join(root, "fox.png") },
      {
        environment: { OMLX_BASE_URL: "http://omlx.test" },
        fetchImplementation,
      },
    );

    assert.equal(result.model, "known-image-model");
    assert.equal(await readFile(path.join(root, "fox.png"), "utf8"), "image");
  });

  it("rejects malformed model discovery payloads without an explicit model", async () => {
    const root = await workspace();

    await rejectsWithCode(
      executeImage(
        { prompt: "a fox", output: path.join(root, "fox.png") },
        {
          environment: { OMLX_BASE_URL: "http://omlx.test" },
          fetchImplementation: async () => Response.json({ models: "invalid" }),
        },
      ),
      "INVALID_MODEL_STATUS",
    );
  });

  it("saves multi-megabyte base64 image data", async () => {
    const root = await workspace();
    const image = Buffer.alloc(8 * 1024 ** 2 + 1, 7);
    const output = path.join(root, "large.png");

    await executeImage(
      { prompt: "a fox", model: "image-model", output },
      {
        environment: { OMLX_BASE_URL: "http://omlx.test" },
        fetchImplementation: async (input: string | URL | Request) =>
          String(input).endsWith("/v1/models/status")
            ? Response.json({
                models: [{ id: "image-model", model_type: "image", capabilities: ["generation"] }],
              })
            : Response.json({ data: [{ b64_json: image.toString("base64") }] }),
      },
    );

    assert.deepEqual(await readFile(output), image);
  });

  it("rejects image responses without decodable image data", async () => {
    const root = await workspace();

    for (const [index, item] of [
      {},
      { b64_json: "YWJj!!!!" },
      { b64_json: "" },
      { b64_json: "YWJ" },
      { b64_json: "YW=j" },
      { b64_json: "Y===" },
    ].entries()) {
      const output = path.join(root, `fox-${index}.png`);

      await rejectsWithCode(
        executeImage(
          { prompt: "a fox", model: "image-model", output },
          {
            environment: { OMLX_BASE_URL: "http://omlx.test" },
            fetchImplementation: async (input: string | URL | Request) => {
              if (String(input).endsWith("/v1/models/status")) {
                return Response.json({
                  models: [
                    {
                      id: "image-model",
                      model_type: "image",
                      capabilities: ["generation"],
                    },
                  ],
                });
              }

              return Response.json({ data: [item] });
            },
          },
        ),
        "INVALID_RESPONSE",
      );
      await assert.rejects(readFile(output), { code: "ENOENT" });
    }
  });

  it("does not bypass authentication failures for an explicit model", async () => {
    const root = await workspace();

    await rejectsWithCode(
      executeImage(
        { prompt: "a fox", model: "known-image-model", output: path.join(root, "fox.png") },
        {
          environment: { OMLX_BASE_URL: "http://omlx.test" },
          fetchImplementation: async () =>
            new Response("unauthorized", { status: 401, statusText: "Unauthorized" }),
        },
      ),
      "AUTHENTICATION_FAILED",
    );
  });

  it("requires absolute paths and rejects existing outputs", async () => {
    const root = await workspace();
    await writeFile(path.join(root, "existing.png"), "existing");
    let fetchCalled = false;

    const unusedFetch = async () => {
      fetchCalled = true;

      return Response.json({});
    };

    await rejectsWithCode(
      executeImage({ prompt: "a fox", output: "../fox.png" }, { fetchImplementation: unusedFetch }),
      "ABSOLUTE_PATH_REQUIRED",
    );

    await rejectsWithCode(
      executeImage(
        { prompt: "a fox", output: path.join(root, "existing.png") },
        { fetchImplementation: unusedFetch },
      ),
      "OUTPUT_CONFLICT",
    );
    assert.equal(fetchCalled, false);
  });

  it("renders identical prompts again when given a new output", async () => {
    const root = await workspace();

    const fetchImplementation = async (input: string | URL | Request) => {
      if (String(input).endsWith("/v1/models/status")) {
        return Response.json({
          models: [{ id: "image-model", model_type: "image", capabilities: ["generation"] }],
        });
      }

      return Response.json({ data: [{ b64_json: Buffer.from("image").toString("base64") }] });
    };

    const dependencies = {
      environment: { OMLX_BASE_URL: "http://omlx.test" },
      fetchImplementation,
    };

    const first = await executeImage(
      { prompt: "same prompt", output: path.join(root, "first.png") },
      dependencies,
    );

    const second = await executeImage(
      { prompt: "same prompt", output: path.join(root, "second.png") },
      dependencies,
    );

    assert.notEqual(first.files[0], second.files[0]);
  });
});
