import assert from "node:assert/strict";
import { test } from "node:test";
import { demoVideos } from "../lib/demo-videos";
import {
  getDemoChannelByCreator,
  getDemoChannelByHandle,
  searchDemoVideos,
} from "../lib/demo-discovery";

test("every sample video creator resolves to a channel page", () => {
  for (const video of demoVideos) {
    const channel = getDemoChannelByHandle(video.creatorHandle);
    assert.ok(channel, `Missing channel for ${video.creator}`);
    assert.equal(channel.name, video.creator);
    assert.ok(channel.videos.some((item) => item.id === video.id));
  }
});

test("channel lookup is exact and unknown handles fail closed", () => {
  assert.equal(getDemoChannelByHandle("not-a-channel"), null);
  assert.equal(getDemoChannelByHandle("../account/settings"), null);
  assert.equal(getDemoChannelByCreator("Room Tone · Sample")?.handle, "room-tone");
});

test("sample search matches title, creator, topic and description", () => {
  assert.deepEqual(searchDemoVideos("Chennai").map((video) => video.id), ["sample-01"]);
  assert.deepEqual(searchDemoVideos("maker").map((video) => video.id), ["sample-02"]);
  assert.deepEqual(searchDemoVideos("studio-session").map((video) => video.id), ["sample-03"]);
});

test("topic filters and search terms combine without exposing unrelated samples", () => {
  assert.deepEqual(searchDemoVideos("", "Music").map((video) => video.id), ["sample-03"]);
  assert.deepEqual(searchDemoVideos("Chennai", "Technology"), []);
  assert.equal(searchDemoVideos("", "For you").length, demoVideos.length);
});
