import React, { useState, useRef, useEffect, useId } from 'react'
import { X, Hash, Search, Loader2, Tag, ListFilter } from 'lucide-react'
import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react'
import { taxonomyApi } from '../../api/taxonomy'
import { getCurrentTenantId } from '../../utils/tenant'

const MediaSearchWidget = ({
    searchTerms = [],
    onChange,
    disabled = false,
    namespace,
    classificationUse = 'media_files',
    placeholder = "Search by title or tags...",
    autoSearch = true, // Auto-trigger search after typing (debounced)
    autoSearchDelay = 500, // Delay in ms for auto-search (debounce)
    imageOrigin = null,
    onImageOriginChange
}) => {
    const textSearchValue = searchTerms.find(term => term.type === 'text')?.value || ''
    const [inputValue, setInputValue] = useState(textSearchValue)
    const [showSuggestions, setShowSuggestions] = useState(false)
    const [selectedIndex, setSelectedIndex] = useState(-1)
    const [availableTags, setAvailableTags] = useState([])
    const [isSearching, setIsSearching] = useState(false)
    const [searchError, setSearchError] = useState('')
    const suggestionsId = useId()
    const tenant = getCurrentTenantId()
    const inputRef = useRef(null)
    const suggestionsRef = useRef(null)
    const autoSearchTimeoutRef = useRef(null)
    const searchTermsRef = useRef(searchTerms)
    searchTermsRef.current = searchTerms

    // Use the same canonical taxonomy as media tagging. Ignore superseded responses.
    useEffect(() => {
        let active = true
        setAvailableTags([])
        setSelectedIndex(-1)
        setSearchError('')
        setIsSearching(Boolean(namespace && !disabled))
        if (!namespace || disabled) return

        const timeout = setTimeout(async () => {
            try {
                const result = await taxonomyApi.terms({
                    namespace,
                    use: classificationUse,
                    status: 'approved',
                    search: inputValue.trim(),
                    page_size: 20,
                    ordering: 'name',
                })
                if (active) setAvailableTags(result.results || [])
            } catch {
                if (active) setSearchError('Could not load tags. Change the search to try again.')
            } finally {
                if (active) setIsSearching(false)
            }
        }, inputValue.trim() ? 300 : 0)
        return () => { active = false; clearTimeout(timeout) }
    }, [namespace, tenant, classificationUse, disabled, inputValue])

    // Cancel pending text searches when leaving this scope or unmounting.
    useEffect(() => {
        return () => {
            if (autoSearchTimeoutRef.current) {
                clearTimeout(autoSearchTimeoutRef.current);
            }
        };
    }, [namespace, tenant, disabled]);

    useEffect(() => {
        setInputValue(textSearchValue)
    }, [textSearchValue])

    // A text query matching a tag name must not hide that tag's suggestion.
    const suggestions = availableTags
        .filter(tag =>
            !searchTerms.some(term =>
                term.type === 'tag' && term.id === tag.id
            )
        )
        .slice(0, 10)

    const handleInputChange = (e) => {
        const value = e.target.value
        setInputValue(value)
        setShowSuggestions(value.length > 0)
        setSelectedIndex(-1)

        // Auto-search: trigger search when user types
        if (autoSearch) {
            // Clear existing auto-search timeout
            if (autoSearchTimeoutRef.current) {
                clearTimeout(autoSearchTimeoutRef.current);
            }

            // Set new auto-search timeout
            autoSearchTimeoutRef.current = setTimeout(() => {
                // Update search with current text value (keep it in input, don't make pill)
                triggerTextSearch(inputRef.current ? inputRef.current.value.trim() : value.trim())
            }, autoSearchDelay);
        }
    }

    // Trigger text search without creating a pill
    const triggerTextSearch = (text) => {
        // Get current tag terms (exclude text type)
        const tagTerms = searchTermsRef.current.filter(term => term.type === 'tag')

        // Create new search terms array with tags plus new text (if any)
        const newSearchTerms = text.trim()
            ? [...tagTerms, { value: text.trim(), type: 'text' }]
            : tagTerms

        onChange(newSearchTerms)
    }

    const handleKeyDown = (e) => {
        if (e.key === 'Escape' && showSuggestions) {
            e.preventDefault()
            e.stopPropagation()
            setShowSuggestions(false)
            setSelectedIndex(-1)
            return
        }
        if (e.key === 'Enter') clearTimeout(autoSearchTimeoutRef.current)
        if (!showSuggestions || isSearching) {
            if (e.key === 'Enter') {
                e.preventDefault()
                // Just trigger search with current text, don't close suggestions
                triggerTextSearch(inputValue.trim())
            }
            return
        }

        // Only show tag suggestions in dropdown
        const totalOptions = suggestions.length

        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault()
                setSelectedIndex(prev =>
                    prev < totalOptions - 1 ? prev + 1 : prev
                )
                break
            case 'ArrowUp':
                e.preventDefault()
                setSelectedIndex(prev => prev > 0 ? prev - 1 : -1)
                break
            case 'Enter':
                e.preventDefault()
                if (selectedIndex >= 0 && selectedIndex < suggestions.length && suggestions[selectedIndex]) {
                    // Selected an existing tag - add as tag pill
                    addTagTerm(suggestions[selectedIndex])
                } else {
                    // No selection, just search with text (don't add pill)
                    triggerTextSearch(inputValue.trim())
                }
                break
        }
    }

    const addTagTerm = (tag) => {
        if (!tag?.id) return

        // Keep equal labels from different types independent.
        const isDuplicate = searchTerms.some(existingTerm =>
            existingTerm.type === 'tag' && existingTerm.id === tag.id
        )
        if (isDuplicate) return

        // Get current search terms
        const tagTerms = searchTerms.filter(term => term.type === 'tag')

        // Add new tag
        const newSearchTerms = [
            ...tagTerms,
            { id: tag.id, value: tag.path || tag.name, type: 'tag' },
        ]

        // The text was used to find this tag; it must not remain as another filter.
        clearTimeout(autoSearchTimeoutRef.current)
        onChange(newSearchTerms)
        setInputValue('')
        setShowSuggestions(false)
        setSelectedIndex(-1)
        inputRef.current?.focus()
    }

    const removeSearchTerm = (termToRemove) => {
        if (termToRemove.type === 'tag') {
            // Remove tag pill
            const newSearchTerms = searchTerms.filter(term =>
                !(term.type === 'tag' && term.id === termToRemove.id)
            )
            onChange(newSearchTerms)
        }
        // Don't handle text type removal - text stays in input field
    }

    const handleSuggestionClick = (tag) => {
        addTagTerm(tag)
    }

    // Close suggestions when clicking outside
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (
                suggestionsRef.current &&
                !suggestionsRef.current.contains(event.target) &&
                !inputRef.current?.contains(event.target)
            ) {
                setShowSuggestions(false)
                setSelectedIndex(-1)
            }
        }

        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    // Only show tag pills (text search is in the input field)
    const tagTerms = searchTerms.filter(term => term.type === 'tag')

    return (
        <div className="space-y-2">
            {/* Search Input */}
            {!disabled && (
                <div className="relative">
                    <div className="flex">
                        <div className="relative flex min-w-0 flex-1 items-center rounded-lg border border-gray-300 focus-within:ring-2 focus-within:ring-blue-500">
                            {isSearching ? (
                                <Loader2 className="w-4 h-4 text-blue-500 absolute left-3 top-1/2 transform -translate-y-1/2 animate-spin" />
                            ) : (
                                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 transform -translate-y-1/2" />
                            )}
                            {onImageOriginChange && imageOrigin !== null && (
                                <button type="button" aria-label="Clear image origin filter" onClick={() => {
                                    onImageOriginChange(null)
                                    inputRef.current?.focus()
                                }}
                                    className="ml-9 inline-flex shrink-0 items-center gap-1 rounded bg-gray-100 px-2 py-1 text-xs text-gray-700 focus-visible:ring-2 focus-visible:ring-blue-500">
                                    {imageOrigin ? 'AI' : 'Not AI'} <X size={12} aria-hidden="true" />
                                </button>
                            )}
                            <input
                                ref={inputRef}
                                type="text"
                                role="combobox"
                                aria-label={placeholder}
                                aria-autocomplete="list"
                                aria-expanded={showSuggestions && Boolean(inputValue.trim())}
                                aria-controls={suggestionsId}
                                aria-activedescendant={showSuggestions && selectedIndex >= 0 ? `${suggestionsId}-${selectedIndex}` : undefined}
                                value={inputValue}
                                onChange={handleInputChange}
                                onKeyDown={handleKeyDown}
                                className={`min-w-0 flex-1 rounded-lg border-0 bg-transparent ${imageOrigin !== null ? 'pl-2' : 'pl-9'} ${onImageOriginChange ? 'pr-10' : 'pr-3'} py-2 focus:outline-none focus:ring-0 disabled:opacity-50`}
                                placeholder={placeholder}
                                disabled={disabled}
                            />
                            {onImageOriginChange && (
                                <Menu>
                                    <MenuButton aria-label="Filter by image origin" className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-2 text-gray-600 hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-blue-500">
                                        <ListFilter size={16} aria-hidden="true" />
                                    </MenuButton>
                                    <MenuItems className="absolute right-0 top-full z-50 mt-1 min-w-36 rounded border border-gray-200 bg-white p-1 text-xs shadow-lg">
                                        {[[null, 'All'], [true, 'AI'], [false, 'Not AI']].map(([value, label]) => (
                                            <MenuItem key={label}>
                                                <button type="button" aria-current={imageOrigin === value ? 'true' : undefined}
                                                    className="block w-full rounded px-3 py-2 text-left data-[focus]:bg-gray-100"
                                                    onClick={() => onImageOriginChange(value)}>
                                                    {label}
                                                </button>
                                            </MenuItem>
                                        ))}
                                    </MenuItems>
                                </Menu>
                            )}
                        </div>
                    </div>

                    {/* Suggestions Dropdown */}
                    {showSuggestions && inputValue.trim() && (
                        <div
                            ref={suggestionsRef}
                            id={suggestionsId}
                            role="listbox"
                            aria-label="Matching tags"
                            className="absolute z-10 mt-1 w-full bg-white border border-gray-300 rounded-lg shadow-lg max-h-48 overflow-y-auto"
                        >
                            {/* Keep cached suggestions visible while fresh results load. */}
                            {isSearching && suggestions.length === 0 && (
                                <div className="px-4 py-3 text-center text-gray-500">
                                    <Loader2 className="w-4 h-4 animate-spin mx-auto mb-1" />
                                    <span className="text-sm">Searching tags...</span>
                                </div>
                            )}

                            {/* Show search results */}
                            {suggestions.length > 0 && suggestions.map((tag, index) => (
                                <button
                                    key={tag.id}
                                    id={`${suggestionsId}-${index}`}
                                    role="option"
                                    aria-selected={index === selectedIndex}
                                    type="button"
                                    onClick={() => handleSuggestionClick(tag)}
                                    className={`w-full px-4 py-2 text-left hover:bg-gray-100 flex items-center ${index === selectedIndex ? 'bg-blue-50 text-blue-700' : 'text-gray-900'
                                        }`}
                                >
                                    <Hash className="w-4 h-4 mr-2 text-blue-500" />
                                    <span className="font-medium">{tag.path || tag.name}</span>
                                    <Tag className="w-3 h-3 ml-2 text-blue-400" />
                                    {tag.usageCount > 0 && (
                                        <span className="ml-auto text-xs text-gray-500">
                                            {tag.usageCount} uses
                                        </span>
                                    )}
                                </button>
                            ))}

                            {/* Show no results message */}
                            {!isSearching && !searchError && suggestions.length === 0 && (
                                <div className="px-4 py-3 text-center text-gray-500">
                                    <span className="text-sm">No matching tags found. Press Enter to search text.</span>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Selected Tag Pills (text search stays in input field) */}
            {tagTerms.length > 0 && (
                <div className="flex flex-wrap gap-2">
                    {tagTerms.map((term) => (
                        <span
                            key={term.id}
                            className="inline-flex items-center px-3 py-1 rounded-full text-sm font-medium bg-blue-100 text-blue-800"
                        >
                            <Hash className="w-3 h-3 mr-1" />
                            {term.value}
                            {!disabled && (
                                <button
                                    onClick={() => removeSearchTerm(term)}
                                    className="ml-2 text-blue-600 hover:text-blue-800"
                                    type="button"
                                    aria-label={`Remove ${term.value}`}
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            )}
                        </span>
                    ))}
                </div>
            )}

            {searchError && <p role="alert" className="text-xs text-red-600">{searchError}</p>}

            {/* Help Text */}
            <div className="text-xs text-gray-500 mt-1">
                {disabled
                    ? "Search terms help filter your media files"
                    : isSearching
                        ? "Searching for tags..."
                        : "Type to search files by text. Click tags to add filters (blue pills). Multiple tags work as AND filters."
                }
            </div>
        </div>
    )
}

export default MediaSearchWidget
