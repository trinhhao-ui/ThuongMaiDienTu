import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react"
import { toast } from "sonner"

import { type CartPublic, StoresService } from "@/client"
import { isLoggedIn } from "@/hooks/useAuth"

export interface BranchInfo {
  id: string
  name: string
  description?: string | null
  address: string
  district: string
  phone?: string | null
  cover_image_url?: string | null
  open_time?: string
  close_time?: string
  is_accepting_orders?: boolean
  is_open_now?: boolean
}

const STORAGE_KEY = "unopizza_selected_branch_id"

interface BranchContextValue {
  branches: BranchInfo[]
  isLoading: boolean
  selectedBranch: BranchInfo | null
  isPickerOpen: boolean
  pickerPrompt: string | null
  pendingSwitchBranch: BranchInfo | null
  isSwitchingBranch: boolean
  openPicker: (prompt?: string) => void
  closePicker: () => void
  requestSelectBranch: (branch: BranchInfo) => Promise<void>
  autoSelectBranchById: (storeId: string) => Promise<void>
  confirmBranchSwitch: () => Promise<void>
  cancelBranchSwitch: () => void
  clearBranch: () => void
}

const BranchContext = createContext<BranchContextValue | null>(null)

export function BranchProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(() =>
    typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null,
  )
  const [isPickerOpen, setIsPickerOpen] = useState(false)
  const [pickerPrompt, setPickerPrompt] = useState<string | null>(null)
  const [pendingSwitchBranch, setPendingSwitchBranch] =
    useState<BranchInfo | null>(null)
  const [isSwitchingBranch, setIsSwitchingBranch] = useState(false)

  const storesQuery = useQuery({
    queryKey: ["public-stores-chain"],
    queryFn: async () => (await StoresService.listPublicStores()).data,
    staleTime: 120_000,
  })

  const branches = useMemo<BranchInfo[]>(
    () => (storesQuery.data?.data ?? []) as BranchInfo[],
    [storesQuery.data],
  )

  const selectedBranch = useMemo<BranchInfo | null>(() => {
    if (!selectedBranchId) return null
    return branches.find((b) => b.id === selectedBranchId) ?? null
  }, [branches, selectedBranchId])

  // Clear stale ID if branch no longer exists once branches loaded
  useEffect(() => {
    if (
      !storesQuery.isLoading &&
      branches.length > 0 &&
      selectedBranchId &&
      !branches.some((b) => b.id === selectedBranchId)
    ) {
      localStorage.removeItem(STORAGE_KEY)
      setSelectedBranchId(null)
    }
  }, [branches, selectedBranchId, storesQuery.isLoading])

  const openPicker = useCallback((prompt?: string) => {
    setPickerPrompt(prompt ?? null)
    setIsPickerOpen(true)
  }, [])

  const closePicker = useCallback(() => {
    setIsPickerOpen(false)
    setPickerPrompt(null)
  }, [])

  const applyBranchLocallyAndSync = useCallback(
    async (branch: BranchInfo, callSwitchApi: boolean) => {
      setIsSwitchingBranch(true)
      try {
        if (callSwitchApi && isLoggedIn()) {
          const token = localStorage.getItem("access_token") || ""
          const r = await fetch("/api/v1/carts/switch-store", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ store_id: branch.id }),
          })
          if (!r.ok) {
            const err = await r.json().catch(() => ({}))
            throw new Error(err?.detail || "Không thể chuyển chi nhánh giỏ hàng")
          }
        }
        localStorage.setItem(STORAGE_KEY, branch.id)
        setSelectedBranchId(branch.id)
        setPendingSwitchBranch(null)
        setIsPickerOpen(false)
        setPickerPrompt(null)
        queryClient.invalidateQueries({ queryKey: ["cart"] })
        queryClient.invalidateQueries({ queryKey: ["public-products"] })
        queryClient.invalidateQueries({ queryKey: ["product-detail"] })
        queryClient.invalidateQueries({ queryKey: ["shipping-quote"] })
        toast.success(`Đã chọn chi nhánh: ${branch.name}`)
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Chuyển chi nhánh thất bại")
      } finally {
        setIsSwitchingBranch(false)
      }
    },
    [queryClient],
  )

  const requestSelectBranch = useCallback(
    async (branch: BranchInfo) => {
      if (selectedBranchId === branch.id) {
        closePicker()
        return
      }
      // Check if user currently has items in either cart
      const instantCart = queryClient.getQueryData<CartPublic>([
        "cart",
        "INSTANT",
      ])
      const standardCart = queryClient.getQueryData<CartPublic>([
        "cart",
        "STANDARD",
      ])
      const hasCartItems =
        (instantCart?.item_count ?? 0) > 0 ||
        (standardCart?.item_count ?? 0) > 0

      if (hasCartItems && selectedBranchId && selectedBranchId !== branch.id) {
        setPendingSwitchBranch(branch)
        return
      }
      await applyBranchLocallyAndSync(branch, isLoggedIn())
    },
    [applyBranchLocallyAndSync, closePicker, queryClient, selectedBranchId],
  )

  const autoSelectBranchById = useCallback(
    async (storeId: string) => {
      if (!storeId || selectedBranchId === storeId) return
      try {
        if (isLoggedIn()) {
          const token = localStorage.getItem("access_token") || ""
          await fetch("/api/v1/carts/switch-store", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ store_id: storeId }),
          })
        }
        localStorage.setItem(STORAGE_KEY, storeId)
        setSelectedBranchId(storeId)
        queryClient.invalidateQueries({ queryKey: ["cart"] })
        queryClient.invalidateQueries({ queryKey: ["shipping-quote"] })
        queryClient.invalidateQueries({ queryKey: ["public-products"] })
      } catch {
        // Silent best-effort auto-routing; user can still pick manually
      }
    },
    [queryClient, selectedBranchId],
  )

  const confirmBranchSwitch = useCallback(async () => {
    if (!pendingSwitchBranch) return
    await applyBranchLocallyAndSync(pendingSwitchBranch, true)
  }, [applyBranchLocallyAndSync, pendingSwitchBranch])

  const cancelBranchSwitch = useCallback(() => {
    setPendingSwitchBranch(null)
  }, [])

  const clearBranch = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY)
    setSelectedBranchId(null)
  }, [])

  return (
    <BranchContext.Provider
      value={{
        branches,
        isLoading: storesQuery.isLoading,
        selectedBranch,
        isPickerOpen,
        pickerPrompt,
        pendingSwitchBranch,
        isSwitchingBranch,
        openPicker,
        closePicker,
        requestSelectBranch,
        autoSelectBranchById,
        confirmBranchSwitch,
        cancelBranchSwitch,
        clearBranch,
      }}
    >
      {children}
    </BranchContext.Provider>
  )
}

export function useBranch() {
  const ctx = useContext(BranchContext)
  if (!ctx) {
    throw new Error("useBranch must be used within BranchProvider")
  }
  return ctx
}
