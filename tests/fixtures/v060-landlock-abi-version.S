# x86-64 freestanding Landlock ABI version-only diagnostic.
# Source-only. No ruleset creation, add_rule, restrict_self, socket or policy change.
.section .text,"ax",@progbits
.globl _start
.type _start,@function
_start:
    movl $444, %eax
    xorl %edi, %edi
    xorl %esi, %esi
    movl $1, %edx
    syscall
    cmpq $1, %rax
    jl .Lerror
    cmpq $32, %rax
    jg .Lother
    jmp .Lwrite
.Lerror:
    cmpq $-38, %rax
    je .Lenosys
    cmpq $-95, %rax
    je .Leopnotsupp
    cmpq $-1, %rax
    je .Leperm
    cmpq $-13, %rax
    je .Leacces
    cmpq $-22, %rax
    je .Leinval
    jmp .Lother
.Lenosys:
    movl $128, %eax
    jmp .Lwrite
.Leopnotsupp:
    movl $129, %eax
    jmp .Lwrite
.Leperm:
    movl $130, %eax
    jmp .Lwrite
.Leacces:
    movl $131, %eax
    jmp .Lwrite
.Leinval:
    movl $132, %eax
    jmp .Lwrite
.Lother:
    movl $255, %eax
.Lwrite:
    subq $16, %rsp
    movb %al, (%rsp)
    movl $1, %eax
    movl $1, %edi
    movq %rsp, %rsi
    movl $1, %edx
    syscall
    cmpq $1, %rax
    jne .Lwrite_failed
    xorl %edi, %edi
    jmp .Lexit
.Lwrite_failed:
    movl $1, %edi
.Lexit:
    movl $60, %eax
    syscall
    ud2
.size _start, .-_start
.section .note.GNU-stack,"",@progbits
