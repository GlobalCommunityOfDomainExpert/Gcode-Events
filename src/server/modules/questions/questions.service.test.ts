import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QuestionsRepository } from "./questions.repository";

const {
  replaceQuestions,
  setAdvancedEnabled,
  saveAdvancedConfiguration,
  saveAdvancedAnswers,
} = await import("./questions.service");

type Fake = Record<string, ReturnType<typeof vi.fn>>;
let repo: Fake;
const r = () => repo as unknown as QuestionsRepository;

beforeEach(() => {
  repo = {};
  for (const n of [
    "questions",
    "options",
    "deleteQuestions",
    "insertQuestion",
    "insertOption",
    "advancedEnabled",
    "setAdvancedEnabled",
    "eventExists",
    "resetAdvanced",
    "isCheckboxChoice",
    "upsertSetting",
    "insertAdvancedOption",
    "updateAdvancedOption",
    "participantEventId",
    "chosenOptions",
    "deleteAdvancedAnswers",
    "insertAdvancedAnswer",
    "advancedSettings",
    "advancedOptions",
  ])
    repo[n] = vi.fn(async () => null);
});

describe("replaceQuestions", () => {
  it("deletes, then inserts each question and its options in order", async () => {
    repo.insertQuestion.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    await replaceQuestions(r(), 10, [
      {
        prompt: "Size?",
        questionType: "RADIO",
        isRequired: 1,
        appliesTo: "ATTENDEE",
        sortOrder: 0,
        options: [
          { label: "S", sortOrder: 0 },
          { label: "M", sortOrder: 1 },
        ],
      },
      {
        prompt: "Bio",
        questionType: "TEXT",
        isRequired: 0,
        appliesTo: "PARTICIPANT",
        sortOrder: 1,
        options: [],
      },
    ]);
    expect(repo.deleteQuestions).toHaveBeenCalledWith(10);
    expect(repo.deleteQuestions.mock.invocationCallOrder[0]).toBeLessThan(
      repo.insertQuestion.mock.invocationCallOrder[0],
    );
    expect(repo.insertQuestion).toHaveBeenNthCalledWith(1, 10, {
      prompt: "Size?",
      questionType: "RADIO",
      isRequired: 1,
      appliesTo: "ATTENDEE",
      sortOrder: 0,
    });
    expect(repo.insertOption.mock.calls).toEqual([
      [1, { label: "S", sortOrder: 0 }],
      [1, { label: "M", sortOrder: 1 }],
    ]);
  });

  it("an empty list clears the questions", async () => {
    await replaceQuestions(r(), 10, []);
    expect(repo.deleteQuestions).toHaveBeenCalledWith(10);
    expect(repo.insertQuestion).not.toHaveBeenCalled();
  });
});

it("setAdvancedEnabled needs the event", async () => {
  repo.eventExists.mockResolvedValue(true);
  await setAdvancedEnabled(r(), 10, true);
  expect(repo.setAdvancedEnabled).toHaveBeenCalledWith(10, true);
  repo.eventExists.mockResolvedValue(false);
  await expect(setAdvancedEnabled(r(), 10, true)).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "Event not found",
  });
});

describe("saveAdvancedConfiguration", () => {
  beforeEach(() => {
    repo.advancedEnabled.mockResolvedValue(true);
    repo.isCheckboxChoice.mockResolvedValue(true);
    let setting = 100;
    repo.upsertSetting.mockImplementation(async () => setting++);
    repo.insertAdvancedOption.mockResolvedValue(500);
    repo.updateAdvancedOption.mockResolvedValue(true);
  });

  it("refuses when advanced questions are off", async () => {
    repo.advancedEnabled.mockResolvedValue(false);
    await expect(saveAdvancedConfiguration(r(), 10, [])).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Advanced questions are not enabled for this event",
    });
    expect(repo.resetAdvanced).not.toHaveBeenCalled();
  });

  it("resets, then saves each level of the tree", async () => {
    await saveAdvancedConfiguration(r(), 10, [
      {
        questionId: 1,
        sourceOptionId: 11,
        enabled: true,
        required: true,
        allowOther: true,
        options: [
          { id: 7, label: " Red ", sortOrder: 3, enabled: false, options: [] },
          { id: null, label: "Blue", enabled: true, required: false, options: [{ id: null, label: "Navy" }] },
        ],
      },
    ]);
    expect(repo.resetAdvanced).toHaveBeenCalledWith(10);
    expect(repo.upsertSetting).toHaveBeenNthCalledWith(1, {
      eventId: 10,
      questionId: 1,
      sourceOptionId: 11,
      parentOptionId: null,
      enabled: 1,
      required: 1,
      allowOther: 1,
    });
    expect(repo.updateAdvancedOption).toHaveBeenCalledWith(100, 7, {
      label: "Red",
      sortOrder: 3,
    });
    // Each choice gets its own (child) setting; allowOther is top-level only.
    expect(repo.upsertSetting).toHaveBeenNthCalledWith(2, {
      eventId: 10,
      questionId: 1,
      sourceOptionId: 11,
      parentOptionId: 7,
      enabled: 0,
      required: 0,
      allowOther: 0,
    });
    // A missing sortOrder falls back to the position.
    expect(repo.insertAdvancedOption).toHaveBeenCalledWith(100, {
      label: "Blue",
      sortOrder: 1,
    });
    expect(repo.upsertSetting).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ parentOptionId: 500, enabled: 1 }),
    );
    expect(repo.insertAdvancedOption).toHaveBeenLastCalledWith(102, {
      label: "Navy",
      sortOrder: 0,
    });
  });

  it.each([
    [
      "a choice that isn't a checkbox option of the event",
      () => repo.isCheckboxChoice.mockResolvedValue(false),
      [{ questionId: 1, sourceOptionId: 11 }],
      "Checkbox choice was not found for this event",
    ],
    [
      "an enabled follow-up with no choices",
      () => undefined,
      [{ questionId: 1, sourceOptionId: 11, enabled: true, options: [] }],
      "Add at least one choice to an enabled follow-up",
    ],
    [
      "a blank choice label",
      () => undefined,
      [{ questionId: 1, sourceOptionId: 11, options: [{ id: null, label: "  " }] }],
      "Follow-up choice label is required",
    ],
    [
      "a choice id from another parent",
      () => repo.updateAdvancedOption.mockResolvedValue(false),
      [{ questionId: 1, sourceOptionId: 11, options: [{ id: 9, label: "X" }] }],
      "Follow-up choice does not belong to this parent",
    ],
  ])("refuses %s", async (_, arrange, roots, message) => {
    arrange();
    await expect(saveAdvancedConfiguration(r(), 10, roots)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message,
    });
  });
});

describe("saveAdvancedAnswers", () => {
  // Question 1 (CHECKBOX) has choices 11 "Guitar" and 12 "Other". Setting
  // 100 is the follow-up under Guitar (choices 501, 502), setting 101 the
  // nested one under 501 (choice 601), setting 102 the "Other" text box.
  const settings = [
    { setting_id: 100, question_id: 1, source_option_id: 11, parent_adv_option_id: null, is_enabled: 1, is_required: 1, allow_other: 0 },
    { setting_id: 101, question_id: 1, source_option_id: 11, parent_adv_option_id: 501, is_enabled: 1, is_required: 0, allow_other: 0 },
    { setting_id: 102, question_id: 1, source_option_id: 12, parent_adv_option_id: null, is_enabled: 0, is_required: 0, allow_other: 1 },
  ];

  beforeEach(() => {
    repo.participantEventId.mockResolvedValue(10);
    repo.advancedEnabled.mockResolvedValue(true);
    repo.advancedSettings.mockResolvedValue(settings);
    repo.advancedOptions.mockResolvedValue([
      { id: 501, setting_id: 100 },
      { id: 502, setting_id: 100 },
      { id: 601, setting_id: 101 },
    ]);
    repo.questions.mockResolvedValue([{ id: 1, question_type: "CHECKBOX" }]);
    repo.options.mockResolvedValue([
      { id: 11, question_id: 1, option_label: "Guitar" },
      { id: 12, question_id: 1, option_label: " Other " },
    ]);
    repo.chosenOptions.mockResolvedValue([{ question_id: 1, option_id: 11 }]);
  });

  const pick = (over = {}) => ({
    questionId: 1,
    settingId: 100,
    sourceOptionId: 11,
    advancedOptionId: 501,
    isOther: false,
    ...over,
  });

  it("replaces the answers, copying the tree position from the setting", async () => {
    await saveAdvancedAnswers(r(), 900, [
      pick(),
      pick({ settingId: 101, parentAdvancedOptionId: 501, advancedOptionId: 601 }),
    ]);
    expect(repo.deleteAdvancedAnswers).toHaveBeenCalledWith(900);
    expect(repo.insertAdvancedAnswer.mock.calls).toEqual([
      [
        {
          participantId: 900,
          settingId: 100,
          questionId: 1,
          sourceOptionId: 11,
          parentOptionId: null,
          advancedOptionId: 501,
          isOther: 0,
          answerText: null,
        },
      ],
      [expect.objectContaining({ settingId: 101, parentOptionId: 501, advancedOptionId: 601 })],
    ]);
  });

  it("refuses when advanced questions are off", async () => {
    repo.advancedEnabled.mockResolvedValue(false);
    await expect(saveAdvancedAnswers(r(), 900, [pick()])).rejects.toMatchObject({
      message: "Advanced questions are not enabled for this event",
    });
  });

  it.each([
    ["an unknown setting", pick({ settingId: 999 })],
    ["a choice from another setting", pick({ advancedOptionId: 601 })],
    ["a follow-up whose base choice isn't ticked", pick({ settingId: 102, sourceOptionId: 12 })],
    ["a nested pick without its parent", pick({ settingId: 101, parentAdvancedOptionId: 502, advancedOptionId: 601 })],
    ["a nested pick whose parent wasn't picked", pick({ settingId: 101, parentAdvancedOptionId: 501, advancedOptionId: 601 })],
    ["Other text where Other isn't allowed", pick({ advancedOptionId: undefined, isOther: true, answerText: "x" })],
  ])("refuses %s", async (_, item) => {
    await expect(saveAdvancedAnswers(r(), 900, [item])).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Invalid advanced answer",
    });
    expect(repo.deleteAdvancedAnswers).not.toHaveBeenCalled();
  });

  it("needs a pick for a required follow-up that's showing", async () => {
    await expect(saveAdvancedAnswers(r(), 900, [])).rejects.toMatchObject({
      message: "Please choose an answer for each required follow-up",
    });
    // Not showing (Guitar not ticked) → not required.
    repo.chosenOptions.mockResolvedValue([]);
    await expect(saveAdvancedAnswers(r(), 900, [])).resolves.toBeUndefined();
  });

  it("needs the text for a ticked Other, and accepts it", async () => {
    repo.chosenOptions.mockResolvedValue([{ question_id: 1, option_id: 12 }]);
    await expect(saveAdvancedAnswers(r(), 900, [])).rejects.toMatchObject({
      message: "Please specify the selected Other answer",
    });
    const other = {
      questionId: 1,
      settingId: 102,
      sourceOptionId: 12,
      isOther: true,
      answerText: "Ukulele",
    };
    await saveAdvancedAnswers(r(), 900, [other]);
    expect(repo.insertAdvancedAnswer).toHaveBeenCalledWith(
      expect.objectContaining({ settingId: 102, isOther: 1, answerText: "Ukulele", advancedOptionId: null }),
    );
  });

  it("refuses blank Other text", async () => {
    repo.chosenOptions.mockResolvedValue([{ question_id: 1, option_id: 12 }]);
    await expect(
      saveAdvancedAnswers(r(), 900, [
        { questionId: 1, settingId: 102, sourceOptionId: 12, isOther: true, answerText: "  " },
      ]),
    ).rejects.toMatchObject({ message: "Invalid advanced answer" });
  });

  it("404s for an unknown registration", async () => {
    repo.participantEventId.mockResolvedValue(null);
    await expect(saveAdvancedAnswers(r(), 900, [])).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
