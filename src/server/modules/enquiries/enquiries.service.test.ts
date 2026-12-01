import { beforeEach, expect, it, vi } from "vitest";

const repo = vi.hoisted(() => ({
  findEventTitle: vi.fn(),
  insert: vi.fn(),
}));

vi.mock("./enquiries.repository", () => ({ enquiriesRepository: repo }));

const { enquiriesService: svc } = await import("./enquiries.service");
const { submitEnquirySchema } = await import("./enquiries.schemas");

beforeEach(() => {
  vi.clearAllMocks();
  repo.findEventTitle.mockResolvedValue("Jazz Night");
});

it("stores the enquiry with the event title and absent fields as null", async () => {
  await svc.submit(10, { email: "a@x.com", message: "When are doors?" });
  expect(repo.insert).toHaveBeenCalledWith({
    eventId: 10,
    eventTitle: "Jazz Night",
    email: "a@x.com",
    phone: null,
    message: "When are doors?",
    topic: null,
    image: null,
  });
});

it("404s for an unknown event", async () => {
  repo.findEventTitle.mockResolvedValue(null);
  await expect(
    svc.submit(10, { email: "a@x.com", message: "Hello there" }),
  ).rejects.toMatchObject({ code: "NOT_FOUND", message: "Event not found" });
  expect(repo.insert).not.toHaveBeenCalled();
});

it("lower-cases and trims the email", async () => {
  await svc.submit(10, { email: " A@X.com ", message: "Hello there" });
  expect(repo.insert).toHaveBeenCalledWith(
    expect.objectContaining({ email: "a@x.com" }),
  );
});

it("rejects an email the package's pattern would", async () => {
  await expect(
    svc.submit(10, { email: "o'brien@x.com", message: "Hello there" }),
  ).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "Enter a valid email address",
  });
  expect(repo.insert).not.toHaveBeenCalled();
});

it("strips spaces, dashes and parens from the phone", async () => {
  await svc.submit(10, {
    email: "a@x.com",
    phone: "+91 (98765) 43-210",
    message: "Hello there",
  });
  expect(repo.insert).toHaveBeenCalledWith(
    expect.objectContaining({ phone: "+919876543210" }),
  );
});

it("rejects a malformed phone", async () => {
  await expect(
    svc.submit(10, { email: "a@x.com", phone: "12345", message: "Hello there" }),
  ).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "Enter a valid phone number",
  });
  expect(repo.insert).not.toHaveBeenCalled();
});

it("trims the message and topic, and passes the image through", async () => {
  await svc.submit(10, {
    email: "a@x.com",
    message: "  Hello there  ",
    topic: "  Tickets ",
    image: "data:image/png;base64,AAAA",
  });
  expect(repo.insert).toHaveBeenCalledWith(
    expect.objectContaining({
      message: "Hello there",
      topic: "Tickets",
      image: "data:image/png;base64,AAAA",
    }),
  );
});

it("only accepts image data URLs", () => {
  const base = { email: "a@x.com", message: "Hello there" };
  expect(
    submitEnquirySchema.safeParse({ ...base, image: "data:image/jpeg;base64,AAAA" })
      .success,
  ).toBe(true);
  expect(
    submitEnquirySchema.safeParse({ ...base, image: "https://evil.example/x.png" })
      .success,
  ).toBe(false);
  expect(
    submitEnquirySchema.safeParse({ ...base, image: "data:text/html;base64,AAAA" })
      .success,
  ).toBe(false);
});
