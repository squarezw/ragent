import { useState, useRef, useCallback } from "react";
import axios from "@/lib/axios";

export interface Segment {
  id: number;
  segment_index: number;
  segment_text: string;
  status: string;
  file_id: number;
  originalname: string;
  filename: string;
  mimetype: string;
  path: string;
}

export const useChatSegments = () => {
  const [segments, setSegments] = useState<{ [key: number]: Segment[] }>({});
  const [segmentsLoading, setSegmentsLoading] = useState<{ [key: number]: boolean }>({});

  const generation = useRef(0);
  const resetSegments = useCallback(() => {
    generation.current++;
    setSegments({});
    setSegmentsLoading({});
  }, []);

  // 获取指定消息的段落内容
  const fetchSegments = useCallback(
    async (segmentIds: number[], messageIndex: number) => {
      if (!segmentIds || segmentIds.length === 0) return;

      // 如果已经加载过，直接返回
      if (segments[messageIndex]) return;

      const view = generation.current;
      setSegmentsLoading((prev) => ({ ...prev, [messageIndex]: true }));
      try {
        const res = await axios.post("/api/knowledge/segments/by-ids", {
          segment_ids: segmentIds,
        }, {
          suppressErrorToast: true,
          validateStatus: status => status === 404 || status === 403 || (status >= 200 && status < 300),
        });
        if (view !== generation.current) return;
        setSegments((prev) => ({ ...prev, [messageIndex]: res.status === 200 ? res.data.segments : [] }));
      } catch (error) {
        console.error("获取引用内容失败:", error);
      } finally {
        if (view === generation.current) setSegmentsLoading((prev) => ({ ...prev, [messageIndex]: false }));
      }
    },
    [segments]
  );

  return {
    segments,
    segmentsLoading,
    fetchSegments,
    resetSegments,
  };
};
