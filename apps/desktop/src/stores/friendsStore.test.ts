import { beforeEach, describe, expect, it } from "vitest";

import { useFriendsStore } from "./friendsStore";

describe("friendsStore", () => {
  beforeEach(() => {
    useFriendsStore.getState().reset();
  });

  it("handles FRIEND_REQUEST_CREATE, FRIEND_UPDATE, and PRESENCE_UPDATE events", () => {
    const store = useFriendsStore.getState();

    store.applyGatewayEvent({
      t: "FRIEND_REQUEST_CREATE",
      d: {
        id: "req-1",
        direction: "incoming",
        user_id: "user-2",
        username: "bob",
        display_name: "Bob",
        status: "online",
        custom_status: null,
        created_at: "2026-12-04T00:00:00Z",
      },
    });
    expect(useFriendsStore.getState().incomingRequests).toHaveLength(1);

    store.applyGatewayEvent({
      t: "PRESENCE_UPDATE",
      d: { user_id: "user-2", status: "dnd", custom_status: "Busy" },
    });
    expect(useFriendsStore.getState().presenceByUserId["user-2"]).toEqual({
      status: "dnd",
      custom_status: "Busy",
    });
    expect(useFriendsStore.getState().incomingRequests[0].status).toBe("dnd");

    store.applyGatewayEvent({
      t: "FRIEND_UPDATE",
      d: { kind: "request_removed", user_id: "user-2", request_id: "req-1" },
    });
    expect(useFriendsStore.getState().incomingRequests).toHaveLength(0);
  });
});
