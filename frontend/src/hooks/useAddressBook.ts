import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { AddressesService, type UserAddressPublic } from "@/client"

export interface AddressPayload {
  recipient_name: string
  phone: string
  address_line: string
  district: string
  city: string
  is_default: boolean
}

interface UseAddressBookOptions {
  onCreated?: (addr: UserAddressPublic) => void
  onUpdated?: (addr: UserAddressPublic) => void
  onDeleted?: (addressId: string) => void
}

export function useAddressBook(options?: UseAddressBookOptions) {
  const queryClient = useQueryClient()

  const addressesQuery = useQuery({
    queryKey: ["my-addresses"],
    queryFn: async () => (await AddressesService.listMyAddresses()).data,
  })

  const createAddressMutation = useMutation({
    mutationFn: (body: AddressPayload) =>
      AddressesService.createMyAddress({ body }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["my-addresses"] })
      options?.onCreated?.(res.data)
      toast.success("Đã thêm địa chỉ giao hàng mới!")
    },
    onError: () => toast.error("Không thể thêm địa chỉ mới"),
  })

  const updateAddressMutation = useMutation({
    mutationFn: ({
      addressId,
      body,
    }: {
      addressId: string
      body: Partial<AddressPayload>
    }) =>
      AddressesService.updateMyAddress({
        path: { address_id: addressId },
        body,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["my-addresses"] })
      options?.onUpdated?.(res.data)
      toast.success("Đã cập nhật sổ địa chỉ!")
    },
    onError: () => toast.error("Không thể cập nhật địa chỉ"),
  })

  const setDefaultAddressMutation = useMutation({
    mutationFn: (addressId: string) =>
      AddressesService.updateMyAddress({
        path: { address_id: addressId },
        body: { is_default: true },
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["my-addresses"] })
      options?.onUpdated?.(res.data)
      toast.success("Đã đặt làm địa chỉ mặc định!")
    },
    onError: () => toast.error("Không thể đặt địa chỉ mặc định"),
  })

  const deleteAddressMutation = useMutation({
    mutationFn: (addressId: string) =>
      AddressesService.deleteMyAddress({ path: { address_id: addressId } }),
    onSuccess: (_, addressId) => {
      queryClient.invalidateQueries({ queryKey: ["my-addresses"] })
      options?.onDeleted?.(addressId)
      toast.success("Đã xóa địa chỉ khỏi sổ địa chỉ!")
    },
    onError: () => toast.error("Không thể xóa địa chỉ"),
  })

  return {
    addressesQuery,
    addresses: addressesQuery.data?.data ?? [],
    createAddressMutation,
    updateAddressMutation,
    setDefaultAddressMutation,
    deleteAddressMutation,
  }
}
