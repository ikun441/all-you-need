import test from "node:test";
import assert from "node:assert/strict";
import { capabilityFor, platforms } from "./platforms.js";

test("platform registry separates Xianyu messages from public comments", () => {
  assert.equal(capabilityFor("xianyu", "post_comment").state, "unsupported");
  assert.equal(capabilityFor("xianyu", "send_message").state, "supported");
  assert.equal(platforms.find((platform) => platform.id === "xianyu")?.connection, "not_connected");
});

test("platform registry records current upstream comment-write coverage", () => {
  assert.equal(capabilityFor("douyin", "post_comment").state, "supported");
  assert.equal(capabilityFor("bilibili", "post_comment").state, "partial");
  assert.equal(capabilityFor("weibo", "post_comment").state, "research_required");
  assert.equal(platforms.length, 7);
});
