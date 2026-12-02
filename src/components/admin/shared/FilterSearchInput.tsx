import React from 'react';
import { Search, X } from 'lucide-react';

/**
 * 筛选质感 v3：搜索类筛选字段的受控包装（参考 Linear / Stripe Dashboard /
 * Ant Design 的「带图标搜索框」范式）。
 *
 * 视觉结构：32px 输入框，左侧 16px muted 色 Search 图标（纯装饰），
 * 有值时右侧出现 24px 幽灵清空按钮（点击清空并保持焦点）。
 * 数据流零改动：onChange 仍是「取 event.target.value」的受控约定，
 * 清空通过合成 { target: { value: '' } } 走同一条 onChange 通道。
 * 页面只需把 <input> 换成 <FilterSearchInput>，data-* 测试选择器原样透传。
 */
export interface FilterSearchInputProps extends Omit<React.ComponentPropsWithoutRef<'input'>, 'onChange' | 'type'> {
  /** 受控值（与普通 input 的 value 语义一致）。 */
  value: string;
  /** 与页面既有 onChange(event.target.value) 写法兼容的受控回调。 */
  onChange: (event: { target: { value: string } }) => void;
}

export function FilterSearchInput({ value = '', onChange, ...props }: FilterSearchInputProps) {
  const clear = () => onChange({ target: { value: '' } });
  return (
    <span className="admin-filter-search">
      <Search className="admin-filter-search-icon" aria-hidden="true" />
      <input type="text" {...props} value={value} onChange={event => onChange({ target: { value: event.target.value } })} />
      {value ? (
        <button type="button" className="admin-filter-search-clear" aria-label="清空搜索"
          // mousedown 不抢焦点：清空后焦点仍留在输入框（可继续输入）。
          onMouseDown={event => event.preventDefault()}
          onClick={clear}>
          <X aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}
