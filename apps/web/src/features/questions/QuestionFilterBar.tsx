import { QUESTION_SECTIONS, QUESTION_TYPES, SPECIALITIES } from "@qiyas/contracts";
import type { ChangeEvent } from "react";
import { useI18n } from "../../i18n/index.js";
import { Select } from "../../shared/ui/Select.js";
import { EMPTY_FILTERS, type Filters, filterValue } from "./questions-logic.js";

interface Props {
  filters: Filters;
  searchText: string;
  onSearchText: (value: string) => void;
  onChange: (next: Filters) => void;
}

/** شريط الفلاتر الستة (US-C3): تخصص وقسم ونوع وصعوبة ولغة وبحث نصي في الصياغتين. */
export function QuestionFilterBar({ filters, searchText, onSearchText, onChange }: Props) {
  const { t } = useI18n();
  const pick = (key: keyof Filters) => (event: ChangeEvent<HTMLSelectElement>) =>
    onChange({ ...filters, [key]: filterValue(key, event.target.value), q: searchText.trim() });

  return (
    <form
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      onSubmit={(event) => {
        event.preventDefault();
        onChange({ ...filters, q: searchText.trim() });
      }}
    >
      <Select aria-label={t("q.speciality")} value={filters.speciality} onChange={pick("speciality")}>
        <option value="">{`${t("q.speciality")}: ${t("common.all")}`}</option>
        {SPECIALITIES.map((value) => (
          <option key={value} value={value}>
            {t(`q.speciality_${value}`)}
          </option>
        ))}
      </Select>
      <Select aria-label={t("q.section")} value={filters.section} onChange={pick("section")}>
        <option value="">{`${t("q.section")}: ${t("common.all")}`}</option>
        {QUESTION_SECTIONS.map((value) => (
          <option key={value} value={value}>
            {t(`q.section_${value}`)}
          </option>
        ))}
      </Select>
      <Select aria-label={t("q.type")} value={filters.type} onChange={pick("type")}>
        <option value="">{`${t("q.type")}: ${t("common.all")}`}</option>
        {QUESTION_TYPES.map((value) => (
          <option key={value} value={value}>
            {t(`q.type_${value}`)}
          </option>
        ))}
      </Select>
      <Select aria-label={t("q.difficulty")} value={filters.difficulty} onChange={pick("difficulty")}>
        <option value="">{`${t("q.difficulty")}: ${t("common.all")}`}</option>
        {[1, 2, 3].map((value) => (
          <option key={value} value={String(value)}>
            {t(`q.difficulty_${value}`)}
          </option>
        ))}
      </Select>
      <Select aria-label={t("q.languages")} value={filters.lang} onChange={pick("lang")}>
        <option value="">{`${t("q.languages")}: ${t("common.all")}`}</option>
        <option value="ar">{t("q.lang_ar")}</option>
        <option value="en">{t("q.lang_en")}</option>
        <option value="both">{t("q.lang_both")}</option>
      </Select>
      <div className="flex gap-2 sm:col-span-2 lg:col-span-2">
        <input
          type="search"
          dir="auto"
          maxLength={200}
          aria-label={t("common.search")}
          placeholder={t("browse.searchPlaceholder")}
          value={searchText}
          onChange={(event) => onSearchText(event.target.value)}
          className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-start text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-200"
        />
        <button type="submit" className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50">
          {t("common.search")}
        </button>
      </div>
      <div className="flex items-end lg:col-span-2">
        <button
          type="button"
          className="rounded-lg px-3 py-2 text-sm text-sky-700 hover:underline"
          onClick={() => {
            onSearchText("");
            onChange({ ...EMPTY_FILTERS });
          }}
        >
          {t("common.clearFilters")}
        </button>
      </div>
    </form>
  );
}
