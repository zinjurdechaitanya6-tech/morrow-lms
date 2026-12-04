'use client';

import Link from 'next/link';
import React from 'react';
import { recordRecommendationClick } from '../lib/reco-telemetry';
import { CourseSummary } from '../lib/types';

function formatDuration(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function CourseCard({
  course,
  placement,
}: {
  course: CourseSummary;
  placement?: string;
}) {
  const bg = course.coverColor || '#dce8d9';

  return (
    <Link
      href={`/courses/${course.id}`}
      onClick={() => recordRecommendationClick(course.id, placement)}
      className="group flex flex-col rounded-2xl border border-[#e5e3da] bg-white overflow-hidden transition hover:-translate-y-0.5 hover:shadow-md"
    >
      <div
        className="relative h-40 p-4 flex flex-col justify-between"
        style={{ backgroundColor: bg }}
      >
        {course.coverImage && (
          <img
            src={`https://images.unsplash.com/${course.coverImage}?auto=format&fit=crop&w=720&q=75`}
            alt={course.title}
            className="absolute inset-0 h-full w-full object-cover opacity-35 mix-blend-multiply"
          />
        )}
        <div className="relative flex items-center justify-between">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/80 text-sm">
            {course.icon || '✳'}
          </span>
          <span className="rounded-full bg-white/85 px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase text-[#2d342b]">
            {course.category}
          </span>
        </div>
        <span className="relative text-[11px] font-medium text-[#2d342b]/80">
          {course.level.replace('_', ' ')} · {formatDuration(course.durationMinutes)}
        </span>
      </div>

      <div className="flex-1 p-5 flex flex-col justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold leading-snug group-hover:text-[#335443] transition">
            {course.title}
          </h3>
          <p className="mt-1.5 text-xs text-[#5c645a] line-clamp-2">{course.description}</p>
        </div>

        <div className="space-y-2 pt-2 border-t border-[#f0efe8]">
          <div className="flex items-center justify-between text-xs text-[#5c645a]">
            <span className="truncate">{course.instructor.name}</span>
            <span className="font-medium text-[#181c17]">
              ★ {course.avgRating.toFixed(1)} · {course.enrollmentCount}
            </span>
          </div>

          {course.missingSkills && course.missingSkills.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#6d746b]">
                Missing skills covered
              </p>
              <div className="flex flex-wrap gap-1">
                {course.missingSkills.map((skill) => (
                  <span
                    key={skill}
                    className="rounded-full bg-[#e7ece5] px-2 py-0.5 text-[10px] font-medium text-[#244032]"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            </div>
          )}

          {course.reason && (
            <p className="text-[11px] font-medium text-[#335443] bg-[#eff4ee] rounded-lg px-2.5 py-1.5">
              ✳ {course.reason}
            </p>
          )}
        </div>
      </div>
    </Link>
  );
}
