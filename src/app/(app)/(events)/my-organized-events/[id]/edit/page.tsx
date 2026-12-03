"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { PencilOff } from "lucide-react";
import { EditorSkeleton, LoadErrorState } from "@/components/molecules";
import {
  getEvent,
  listEventFaqs,
  listEventPartners,
  listEventMedia,
  listEventSocialLinks,
  listEventTimeline,
  getEventQuestions,
} from "@/lib/api/events";
import {
  toEventDraft,
  attachAdvancedQuestionConfiguration,
} from "@/lib/api/adapters";
import { EventEditor } from "@/app/(app)/(events)/my-organized-events/_components/event-editor";
import type { EventDetail } from "@/lib/api/events";
import { EventDetailData } from "@/lib/zod/event";
import { isMissing } from "@/lib/api/is-missing";

type LoadStatus = "loading" | "missing" | "error" | "ready";

export default function EditOrganizedEventPage() {
  const params = useParams<{ id: string }>();
  const [draft, setDraft] = useState<EventDetailData | undefined>(undefined);
  const [detail, setDetail] = useState<EventDetail | undefined>(undefined);
  const [status, setStatus] = useState<LoadStatus>("loading");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setStatus("loading");
      try {
        const [detail, timeline, questions, links, media, faqs, partners] =
          await Promise.all([
            getEvent(params.id),
            listEventTimeline(params.id),
            getEventQuestions(params.id),
            listEventSocialLinks(params.id),
            listEventMedia(params.id),
            listEventFaqs(params.id),
            listEventPartners(params.id),
          ]);
        if (cancelled) return;
        const draft = toEventDraft(
          detail,
          timeline,
          questions.questions,
          links,
          media,
          faqs,
          partners,
        );
        draft.advancedAdditionalQuestionsEnabled = questions.advanced.enabled;
        draft.questions = attachAdvancedQuestionConfiguration(
          draft.questions,
          questions.advanced.settings,
          questions.advanced.options,
        );
        setDetail(detail);
        setDraft(draft);
        setStatus("ready");
      } catch (err) {
        if (!cancelled) setStatus(isMissing(err) ? "missing" : "error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params.id]);

  if (!draft && !detail && status === "loading") {
    return <EditorSkeleton />;
  }

  if (!draft || !detail) {
    return (
      <LoadErrorState
        missing={status === "missing"}
        icon={PencilOff}
        title="Can't edit this event"
        description="This event doesn't exist."
        actionHref="/my-organized-events"
        actionLabel="Back to Organizing"
      />
    );
  }

  return (
    <EventEditor
      mode="edit"
      eventId={params.id}
      initialData={draft}
      baseDetail={detail}
    />
  );
}
